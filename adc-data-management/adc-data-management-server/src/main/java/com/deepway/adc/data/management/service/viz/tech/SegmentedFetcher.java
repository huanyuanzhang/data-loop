package com.deepway.adc.data.management.service.viz.tech;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executor;
import java.util.concurrent.atomic.AtomicReference;

/**
 * 分段拉取（通用纯逻辑）
 *
 * <p>把离散字节区间按连续性贪心归并为若干"段"，段内一次 Range 读取、
 * 段间并发拉取，用于降低"逐成员拉取"带来的往返开销（尤其 BOS 高延迟）。</p>
 *
 * <p>通过注入 {@link RangeReader} 回调，使本地/BOS 数据源都能复用同一套归并与并发策略。
 * 任一段失败即快速终止（后续段不再发起，省带宽）。</p>
 */
public class SegmentedFetcher {

    /** 相邻区间间隙 ≤ 此值时并入同段（默认 512KB） */
    public static final long DEFAULT_GAP_BYTES = 512 * 1024;
    /** 单次总拉取量硬上限（默认 128MB，防 OOM） */
    public static final long DEFAULT_MAX_BYTES = 128L * 1024 * 1024;
    /** 默认段间并发数 */
    public static final int DEFAULT_CONCURRENCY = 4;

    /** 一个待拉取的字节区间（成功后 bytes 会被原地填充） */
    public static class RangePiece {
        /** 起始字节偏移 */
        public final long start;
        /** 字节长度 */
        public final long size;
        /** 拉取后的字节 */
        public byte[] bytes;

        public RangePiece(long start, long size) {
            this.start = start;
            this.size = size;
        }
    }

    /** 区间读取器：[start, endExclusive) => 字节 */
    @FunctionalInterface
    public interface RangeReader {
        byte[] read(long start, long endExclusive) throws Exception;
    }

    /** 分段拉取统计 */
    public record Stats(int segments, long fetchedBytes, long memberBytes) {
    }

    /**
     * 分段拉取：按连续性归并 + 段间并发
     *
     * @param executor 段间并发执行器（并发度即其线程池大小）
     * @param pieces   待拉取区间（本方法会原地填充 pieces[i].bytes）
     * @param reader   区间读取器
     * @return 分段数 / 实际拉取字节 / 成员净字节
     */
    public static Stats fetchInSegments(Executor executor, List<RangePiece> pieces,
                                        RangeReader reader) {
        return fetchInSegments(executor, pieces, reader, DEFAULT_GAP_BYTES, DEFAULT_MAX_BYTES);
    }

    public static Stats fetchInSegments(Executor executor, List<RangePiece> pieces,
                                        RangeReader reader, long gapBytes, long maxBytes) {
        // 1. 贪心归并连续段（end 为开区间；重复/重叠区间也安全归入同段）
        List<RangePiece> sorted = new ArrayList<>(pieces);
        sorted.sort(Comparator.comparingLong(p -> p.start));

        List<long[]> segments = new ArrayList<>();
        for (RangePiece p : sorted) {
            long[] last = segments.isEmpty() ? null : segments.get(segments.size() - 1);
            if (last != null && p.start - last[1] <= gapBytes) {
                last[1] = Math.max(last[1], p.start + p.size);
            } else {
                segments.add(new long[]{p.start, p.start + p.size});
            }
        }

        // 2. 总量硬上限（先算后拉，超限直接拒绝，避免拉到一半才发现）
        long fetchedBytes = 0;
        for (long[] seg : segments) {
            fetchedBytes += seg[1] - seg[0];
        }
        if (fetchedBytes > maxBytes) {
            throw new IllegalArgumentException(
                    String.format("批量拉取总量超出上限：%d 段共 %dMB（上限 %dMB），请减少单次成员数",
                            segments.size(), fetchedBytes / 1048576, maxBytes / 1048576));
        }

        // 3. 段间并发拉取；任一段失败即快速终止（后续段不再发起，省带宽）
        AtomicReference<Throwable> firstError = new AtomicReference<>();
        List<CompletableFuture<Void>> futures = new ArrayList<>(segments.size());
        for (long[] seg : segments) {
            futures.add(CompletableFuture.runAsync(() -> {
                if (firstError.get() != null) {
                    return;
                }
                try {
                    byte[] buf = reader.read(seg[0], seg[1]);
                    for (RangePiece p : sorted) {
                        if (p.start >= seg[0] && p.start + p.size <= seg[1]) {
                            int from = (int) (p.start - seg[0]);
                            p.bytes = java.util.Arrays.copyOfRange(buf, from, from + (int) p.size);
                        }
                    }
                } catch (Throwable e) {
                    firstError.compareAndSet(null, e);
                }
            }, executor));
        }
        CompletableFuture.allOf(futures.toArray(new CompletableFuture[0])).join();
        Throwable err = firstError.get();
        if (err != null) {
            throw new IllegalStateException("分段拉取失败: " + err.getMessage(), err);
        }

        long memberBytes = 0;
        for (RangePiece p : pieces) {
            memberBytes += p.size;
        }
        return new Stats(segments.size(), fetchedBytes, memberBytes);
    }

    private SegmentedFetcher() {
    }
}

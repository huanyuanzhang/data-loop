package com.deepway.adc.data.management.service.viz.tech;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.github.benmanes.caffeine.cache.Weigher;
import com.github.benmanes.caffeine.cache.stats.CacheStats;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Topic 帧索引缓存（Caffeine LRU + TreeMap 最近邻查询）
 *
 * <p>解决播放时每秒数十次 parquet 全量解析导致的 OOM 与 IO 灾难。
 * 缓存 key 为 {@code clipRoot::version::topicPath}，value 为该 topic
 * parquet 的全量索引 {@link TopicParquetReader.TopicFrameIndex}（frame_id → payload_json）。
 *
 * <h3>内存控制</h3>
 * <ul>
 *   <li>按字节数计重，硬上限 100MB（{@link #MAX_WEIGHT_BYTES}）</li>
 *   <li>每项权重 ≈ payload_json 字符串总长度（近似估算，含 TreeMap 节点开销）</li>
 *   <li>LRU 淘汰：超限时驱逐最近最少访问的 topic 索引</li>
 * </ul>
 *
 * <h3>并发安全</h3>
 * <ul>
 *   <li>Caffeine 自带并发控制，{@code get(key, loader)} 同 key 单飞</li>
 *   <li>同一 clip+topic 并发查询只触发一次全量解析，其余线程等待</li>
 * </ul>
 *
 * <h3>最近邻查询</h3>
 * <p>{@link TreeMap#floorEntry} + {@link TreeMap#ceilingEntry} 双向最近邻，
 * 取 diff 更小的一方；全空时返回 null。
 *
 * <p>数据源无关：调用方通过 {@link BytesProvider} 提供字节数组
 * （本地走 {@code Files.readAllBytes}，BOS 走 {@code bos.getObject}），
 * 缓存层只负责加载与查询，不关心字节来源。
 */
@Component
@Slf4j
public class TopicFrameCache {

    /** 缓存总内存上限：100MB（payload 字符串总长度近似） */
    private static final long MAX_WEIGHT_BYTES = 100L * 1024 * 1024;

    /** 单项访问后 30 分钟过期（防止 clip 数据变更后命中陈旧索引） */
    private static final Duration EXPIRE_AFTER_ACCESS = Duration.ofMinutes(30);

    private final TopicParquetReader topicParquetReader;

    /**
     * 主缓存：key = clipRoot::version::topicPath，value = 全量索引
     *
     * <p>使用 Caffeine 的 {@code get(key, loader)} 保证同 key 单飞加载。
     */
    private final Cache<String, TopicParquetReader.TopicFrameIndex> cache;

    /**
     * 辅助 inflight 表：防止 Caffeine loader 抛异常时反复全量加载
     *
     * <p>Caffeine 的 {@code get(key, loader)} 在 loader 抛异常时不缓存结果，
     * 并发场景下可能反复触发 loader。inflight 表用 CompletableFuture 标记"正在加载"，
     * 同 key 后续请求等待同一 Future，避免重复加载。
     */
    private final Map<String, CompletableFuture<TopicParquetReader.TopicFrameIndex>> inflight =
            new ConcurrentHashMap<>();

    public TopicFrameCache(TopicParquetReader topicParquetReader) {
        this.topicParquetReader = topicParquetReader;
        Weigher<String, TopicParquetReader.TopicFrameIndex> weigher =
                (key, value) -> estimateWeight(value);
        this.cache = Caffeine.newBuilder()
                .maximumWeight(MAX_WEIGHT_BYTES)
                .weigher(weigher)
                .expireAfterAccess(EXPIRE_AFTER_ACCESS)
                .recordStats()
                .build();
    }

    /**
     * 按 frameId 查询单帧 payload_json
     *
     * @param cacheKey {@code clipRoot::version::topicPath}
     * @param frameId 查询帧 ID（lidar 时间戳纳秒字符串）
     * @param bytesProvider parquet 字节提供器（缓存未命中时调用，按数据源不同实现）
     * @param sourceName 日志标识（如 BOS key 或本地路径），仅用于错误日志
     * @return 命中行的 payload_json；parquet 为空或 frame_id 不存在时返回 null
     */
    public String getPayload(String cacheKey, String frameId, BytesProvider bytesProvider, String sourceName) {
        log.info("[getPayload][入口] cacheKey={} frameId={} sourceName={}", cacheKey, frameId, sourceName);
        if (frameId == null || frameId.isEmpty()) {
            log.info("[getPayload][跳过] frameId 为空");
            return null;
        }
        Long target;
        try {
            target = Long.parseLong(frameId);
            log.info("[getPayload][parseLong 成功] target={}", target);
        } catch (NumberFormatException e) {
            // frame_id 非数字时降级为字符串精确匹配
            target = null;
            log.warn("[getPayload][parseLong 失败] frameId={} 不是数字 → target=null → 后续字符串精确匹配也走不到", frameId);
        }
        TopicParquetReader.TopicFrameIndex index = getIndex(cacheKey, bytesProvider, sourceName);
        if (index == null || index.frameIdToPayload().isEmpty()) {
            log.info("[getPayload][索引为空] indexNull={} mapEmpty={}", index == null, index == null || index.frameIdToPayload().isEmpty());
            return null;
        }
        TreeMap<Long, String> map = index.frameIdToPayload();
        log.info("[getPayload][索引统计] mapSize={} firstKey={} lastKey={}",
                map.size(),
                map.isEmpty() ? "null" : String.valueOf(map.firstKey()),
                map.isEmpty() ? "null" : String.valueOf(map.lastKey()));
        // 精确匹配优先
        String exact = map.get(target);
        if (exact != null) {
            log.info("[getPayload][精确命中] target={} payloadLen={}", target, exact.length());
            return exact;
        }
        log.info("[getPayload][未精确命中] target={}", target);
        if (target == null) {
            log.warn("[getPayload][返回 null] target=null 因 frameId 非数字，无法走最近邻查询");
            return null;
        }
        // 最近邻：floorEntry + ceilingEntry 取 diff 更小
        Map.Entry<Long, String> floor = map.floorEntry(target);
        Map.Entry<Long, String> ceil = map.ceilingEntry(target);
        Map.Entry<Long, String> best = chooseNearest(floor, ceil, target);
        log.info("[getPayload][最近邻] floor={} ceil={} best={} payloadLen={}",
                floor == null ? "null" : floor.getKey(),
                ceil == null ? "null" : ceil.getKey(),
                best == null ? "null" : best.getKey(),
                best == null ? 0 : best.getValue().length());
        return best == null ? null : best.getValue();
    }

    /**
     * 获取 topic 的 messageType（缓存未命中时触发全量索引加载）
     */
    public String getMessageType(String cacheKey, BytesProvider bytesProvider, String sourceName) {
        TopicParquetReader.TopicFrameIndex index = getIndex(cacheKey, bytesProvider, sourceName);
        return index == null ? null : index.messageType();
    }

    /**
     * 主动失效某个 clip 的所有 topic 缓存（如 clip 数据更新）
     */
    public void invalidateClip(String clipRoot, String version) {
        String prefix = clipRoot + "::" + version + "::";
        cache.asMap().keySet().removeIf(k -> k.startsWith(prefix));
    }

    /** 缓存统计（监控用） */
    public CacheStats stats() {
        return cache.stats();
    }

    // ==================== 内部 ====================

    private TopicParquetReader.TopicFrameIndex getIndex(String cacheKey, BytesProvider bytesProvider, String sourceName) {
        // inflight 单飞：同 key 并发只触发一次全量加载
        CompletableFuture<TopicParquetReader.TopicFrameIndex> future = inflight.computeIfAbsent(cacheKey, k -> {
            TopicParquetReader.TopicFrameIndex cached = cache.getIfPresent(cacheKey);
            if (cached != null) {
                return CompletableFuture.completedFuture(cached);
            }
            return CompletableFuture.supplyAsync(() -> {
                try {
                    byte[] bytes = bytesProvider.get();
                    if (bytes == null || bytes.length == 0) {
                        return TopicParquetReader.TopicFrameIndex.EMPTY;
                    }
                    TopicParquetReader.TopicFrameIndex index = topicParquetReader.buildIndex(bytes, sourceName);
                    cache.put(cacheKey, index);
                    return index;
                } catch (Exception e) {
                    log.warn("[getIndex][全量索引加载失败 cacheKey={} source={} err={}]", cacheKey, sourceName, e.getMessage());
                    return TopicParquetReader.TopicFrameIndex.EMPTY;
                }
            });
        });
        try {
            return future.join();
        } finally {
            // 加载完成后清理 inflight 标记（后续请求走 Caffeine 缓存）
            inflight.remove(cacheKey, future);
        }
    }

    private static Map.Entry<Long, String> chooseNearest(
            Map.Entry<Long, String> floor, Map.Entry<Long, String> ceil, long target) {
        if (floor == null) {
            return ceil;
        }
        if (ceil == null) {
            return floor;
        }
        long floorDiff = target - floor.getKey();
        long ceilDiff = ceil.getKey() - target;
        return floorDiff <= ceilDiff ? floor : ceil;
    }

    /**
     * 估算索引项内存权重
     *
     * <p>近似估算：payload 字符串总长度 + TreeMap 节点开销（每节点 ~50 字节）。
     * 不追求精确，只需保证大文件（如 em/lanes 9.8MB）能被正确计重。
     */
    private static int estimateWeight(TopicParquetReader.TopicFrameIndex index) {
        if (index == null) {
            return 0;
        }
        TreeMap<Long, String> map = index.frameIdToPayload();
        long total = 0;
        for (Map.Entry<Long, String> e : map.entrySet()) {
            String payload = e.getValue();
            if (payload != null) {
                // UTF-16 char ~ 2 bytes + String 对象头开销
                total += payload.length() * 2L + 48L;
            }
            // TreeMap.Entry 节点开销
            total += 50L;
        }
        // 防溢出：超过 Integer.MAX_VALUE 时截断
        return total > Integer.MAX_VALUE ? Integer.MAX_VALUE : (int) total;
    }

    /** parquet 字节提供器（数据源无关的抽象） */
    @FunctionalInterface
    public interface BytesProvider {
        /** 返回 parquet 字节数组；无数据时返回 null 或空数组 */
        byte[] get() throws Exception;
    }
}

package com.deepway.adc.data.management.service.viz.source;

import com.deepway.adc.data.management.controller.admin.viz.vo.DatasetIndexVO;
import com.deepway.adc.data.management.controller.admin.viz.vo.TopicFrameVO;
import com.deepway.adc.data.management.controller.admin.viz.vo.TopicInfoVO;
import com.deepway.adc.data.management.framework.viz.bos.VizBosIo;
import com.deepway.adc.data.management.service.viz.DatasetIndexBuilder;
import com.deepway.adc.data.management.service.viz.ViewerLayout;
import com.deepway.adc.data.management.service.viz.tech.SegmentedFetcher;
import com.deepway.adc.data.management.service.viz.tech.TarIndexParquetReader;
import com.deepway.adc.data.management.service.viz.tech.TopicFrameCache;
import com.deepway.adc.data.management.service.viz.tech.TopicParquetReader;
import com.deepway.adc.framework.common.exception.ServiceException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executor;
import java.util.regex.Pattern;

/**
 * BOS Clip 数据源实现
 *
 * <p>与 LocalClipSource 对称，向上层提供同一套"逻辑数据集视图"，
 * 区别仅在于"读 JSON"走全量 GET、"读成员字节"走 Range GET。</p>
 *
 * <p>clipRoot 形如：bos:/bucket/clips/.../clip_xxx，数据组织结构与本地一致：
 * clip_standardization/&lt;version&gt;/...</p>
 */
@Component
@Slf4j
public class BosClipSource implements ClipSource {

    /** index.parquet 缓存上限（每个 payload.tar 一个条目） */
    private static final int MAX_INDEX_CACHE = 64;

    /** topicPath 合法字符集（字母数字下划线斜杠），用于防路径穿越 */
    private static final Pattern TOPIC_PATH_PATTERN = Pattern.compile("^[a-zA-Z0-9_/]+$");

    private final VizBosIo bos;
    private final TarIndexParquetReader tarIndexParquetReader;
    private final TopicParquetReader topicParquetReader;
    private final TopicFrameCache topicFrameCache;
    private final ObjectMapper objectMapper;
    private final Executor segmentExecutor;

    /** parquet 索引缓存（LRU，access-order）：key = `${bucket}/${tarKey}` */
    private final Map<String, CompletableFuture<Map<String, TarMemberEntry>>> indexCache =
            Collections.synchronizedMap(new LinkedHashMap<>(64, 0.75f, true) {
                @Override
                protected boolean removeEldestEntry(Map.Entry<String,
                        CompletableFuture<Map<String, TarMemberEntry>>> eldest) {
                    return size() > MAX_INDEX_CACHE;
                }
            });

    public BosClipSource(VizBosIo bos, TarIndexParquetReader tarIndexParquetReader,
                         TopicParquetReader topicParquetReader,
                         TopicFrameCache topicFrameCache,
                         ObjectMapper objectMapper,
                         @Qualifier("vizSegmentExecutor") Executor segmentExecutor) {
        this.bos = bos;
        this.tarIndexParquetReader = tarIndexParquetReader;
        this.topicParquetReader = topicParquetReader;
        this.topicFrameCache = topicFrameCache;
        this.objectMapper = objectMapper;
        this.segmentExecutor = segmentExecutor;
    }

    // ==================== 版本 / profile ====================

    @Override
    public List<VersionInfo> listVersions(String clipRoot) {
        String[] bk = VizBosIo.parseBosUri(clipRoot);
        String bucket = bk[0];
        String key = bk[1];
        String stdPrefix = VizBosIo.joinKey(key, "clip_standardization");

        List<String> dirs = bos.listDirs(bucket, stdPrefix + "/");
        List<String> versions = dirs.stream()
                .map(d -> d.replaceAll("/+$", ""))
                .map(d -> d.substring(d.lastIndexOf('/') + 1))
                .filter(n -> !n.isEmpty() && !n.equals("fingerprints"))
                .toList();

        JsonNode latest = bos.readJsonSafe(bucket, VizBosIo.joinKey(stdPrefix, "latest.json"));
        String latestVersion = latest == null ? null : latest.path("version").asText(null);

        // 与本地一致：目录与 latest.json 均缺失时视为路径错误，而非静默返回空列表
        if (versions.isEmpty() && latest == null) {
            throw new ServiceException(404, "clip_standardization 目录不存在（请检查 bos 路径）");
        }

        List<VersionInfo> result = new ArrayList<>();
        for (String name : versions) {
            result.add(new VersionInfo(name, "clip_standardization/" + name, name.equals(latestVersion)));
        }
        return result;
    }

    @Override
    public ProfilesResult listProfiles(String clipRoot, String version) {
        String[] bk = VizBosIo.parseBosUri(clipRoot);
        String manifestKey = VizBosIo.joinKey(bk[1], "clip_standardization", version, "clip_manifest.json");
        JsonNode manifest = bos.readJsonSafe(bk[0], manifestKey);
        return DatasetIndexBuilder.profilesFromManifest(manifest);
    }

    // ==================== 数据集索引 ====================

    @Override
    public DatasetIndexVO readIndex(String clipRoot, String version, String profile, List<String> topicChannels,
                                    JsonNode overrideCalib) {
        String[] bk = VizBosIo.parseBosUri(clipRoot);
        String bucket = bk[0];
        String key = bk[1];
        String versionKey = VizBosIo.joinKey(key, "clip_standardization", version);
        DatasetIndexBuilder.JsonReader readJson = relPath -> bos.readJsonSafe(bucket,
                VizBosIo.joinKey(versionKey, relPath));
        return DatasetIndexBuilder.buildClipIndex(readJson, version, profile, hasViewer(bucket, key),
                topicChannels, overrideCalib);
    }

    // ==================== 成员字节读取 ====================

    @Override
    public MemberBytes readMemberBytes(String clipRoot, String version, String tarRelPath, String frameId) {
        String[] bk = VizBosIo.parseBosUri(clipRoot);
        String bucket = bk[0];
        String tarKey = resolveTarKey(bk[1], version, tarRelPath);

        Map<String, TarMemberEntry> index = loadIndex(bucket, tarKey).join();
        TarMemberEntry entry = index.get(String.valueOf(frameId));
        if (entry == null) {
            throw new ServiceException(404, String.format("TAR 成员不存在 (%s#%s)", tarRelPath, frameId));
        }

        // 只 Range GET 拉取成员的 [start, start+size) 字节段，避免整包下载
        byte[] buf = bos.getRange(bucket, tarKey, entry.start(), entry.start() + entry.size() - 1);
        return new MemberBytes(buf, LocalClipSource.memberContentType(entry.logicalPath()));
    }

    @Override
    public List<MemberBytes> readMembers(String clipRoot, String version, List<MemberRef> refs) {
        String[] bk = VizBosIo.parseBosUri(clipRoot);
        String bucket = bk[0];
        String key = bk[1];
        List<MemberBytes> result = new ArrayList<>(refs.size());
        for (int i = 0; i < refs.size(); i++) {
            result.add(null);
        }

        // 按 tar 分组（refs 可能跨多个 payload.tar，如切相机/混合传感器）
        Map<String, List<int[]>> groups = new LinkedHashMap<>();
        for (int idx = 0; idx < refs.size(); idx++) {
            MemberRef ref = refs.get(idx);
            if (ref == null || ref.tar() == null || ref.tar().isEmpty()
                    || ref.frame() == null || ref.frame().isEmpty()) {
                continue;
            }
            groups.computeIfAbsent(ref.tar(), k -> new ArrayList<>()).add(new int[]{idx});
        }

        // 跨 tar 并发拉取（每个 tar 组独立 CompletableFuture，段内仍走 SegmentedFetcher 归并+并发）
        List<CompletableFuture<Void>> tarFutures = new ArrayList<>(groups.size());
        for (Map.Entry<String, List<int[]>> groupEntry : groups.entrySet()) {
            String tarRelPath = groupEntry.getKey();
            List<int[]> items = groupEntry.getValue();
            String tarKey = resolveTarKey(key, version, tarRelPath);

            tarFutures.add(CompletableFuture.runAsync(() -> {
                Map<String, TarMemberEntry> index = loadIndex(bucket, tarKey).join();

                // 逐帧解析偏移；查不到索引的帧保持 null（对应结果槽位）
                List<SegmentedFetcher.RangePiece> pieces = new ArrayList<>();
                List<TarMemberEntry> entries = new ArrayList<>();
                List<Integer> resultIdx = new ArrayList<>();
                for (int[] slot : items) {
                    String frame = refs.get(slot[0]).frame();
                    TarMemberEntry entry = index.get(String.valueOf(frame));
                    if (entry == null) {
                        continue;
                    }
                    pieces.add(new SegmentedFetcher.RangePiece(entry.start(), entry.size()));
                    entries.add(entry);
                    resultIdx.add(slot[0]);
                }
                if (pieces.isEmpty()) {
                    return;
                }

                // 分段归并 + 段间并发 Range GET
                SegmentedFetcher.fetchInSegments(segmentExecutor, pieces,
                        (s, e) -> bos.getRange(bucket, tarKey, s, e - 1));

                for (int i = 0; i < pieces.size(); i++) {
                    SegmentedFetcher.RangePiece p = pieces.get(i);
                    if (p.bytes == null) {
                        continue;
                    }
                    result.set(resultIdx.get(i),
                            new MemberBytes(p.bytes, LocalClipSource.memberContentType(entries.get(i).logicalPath())));
                }
            }, segmentExecutor));
        }
        CompletableFuture.allOf(tarFutures.toArray(new CompletableFuture[0])).join();

        return result;
    }

    // ==================== 成员寻址（预签名直连：只查偏移，不拉字节） ====================

    /**
     * 批量解析成员的 BOS 物理位置（纯寻址，不发 Range GET）。
     *
     * <p>供「浏览器直连」签名接口使用：返回与 refs 同序的位置列表，
     * 帧在索引中不存在（或 ref 非法）的位置为 null。按 tar 分组并发查索引，
     * 索引缓存与 {@link #readMembers} 共享。</p>
     */
    public List<MemberLocation> resolveMemberLocations(String clipRoot, String version, List<MemberRef> refs) {
        String[] bk = VizBosIo.parseBosUri(clipRoot);
        String bucket = bk[0];
        String key = bk[1];
        List<MemberLocation> result = new ArrayList<>(Collections.nCopies(refs.size(), null));

        // 按 tar 分组（与 readMembers 相同的路由：viewer/ 开头走 clip_root，否则走标准化版本目录）
        Map<String, List<Integer>> groups = new LinkedHashMap<>();
        for (int idx = 0; idx < refs.size(); idx++) {
            MemberRef ref = refs.get(idx);
            if (ref == null || ref.tar() == null || ref.tar().isEmpty()
                    || ref.frame() == null || ref.frame().isEmpty()) {
                continue;
            }
            groups.computeIfAbsent(ref.tar(), k -> new ArrayList<>()).add(idx);
        }

        List<CompletableFuture<Void>> tarFutures = new ArrayList<>(groups.size());
        for (Map.Entry<String, List<Integer>> groupEntry : groups.entrySet()) {
            String tarKey = resolveTarKey(key, version, groupEntry.getKey());
            List<Integer> slots = groupEntry.getValue();

            tarFutures.add(CompletableFuture.runAsync(() -> {
                Map<String, TarMemberEntry> index = loadIndex(bucket, tarKey).join();
                for (Integer slot : slots) {
                    TarMemberEntry entry = index.get(String.valueOf(refs.get(slot).frame()));
                    if (entry != null) {
                        result.set(slot, new MemberLocation(bucket, tarKey, entry.start(), entry.size()));
                    }
                }
            }, segmentExecutor));
        }
        CompletableFuture.allOf(tarFutures.toArray(new CompletableFuture[0])).join();

        return result;
    }

    // ==================== Topic 寻址（预签名直连：只定位文件，不读字节） ====================

    /**
     * 批量解析 topic parquet 的 BOS 物理位置（纯寻址，不读字节）。
     *
     * <p>供「浏览器直连」签名接口使用：每个 topicPath 对应
     * {@code clip_standardization/<version>/parsed/topics/<topicPath>/data.parquet} 整文件，
     * 路径拼法与 {@link #readTopicFrame} 完全一致。size 通过 HEAD 获取，
     * 供前端免 HEAD 预估内存；对象不存在的项返回 null。</p>
     */
    public List<TopicLocation> resolveTopicLocations(String clipRoot, String version, List<String> topicPaths) {
        String[] bk = VizBosIo.parseBosUri(clipRoot);
        String bucket = bk[0];
        String stdPrefix = VizBosIo.joinKey(bk[1], "clip_standardization", version);
        List<TopicLocation> result = new ArrayList<>(topicPaths.size());
        for (String topicPath : topicPaths) {
            validateTopicPath(topicPath);
            String parquetKey = VizBosIo.joinKey(stdPrefix, "parsed", "topics", topicPath, "data.parquet");
            long size;
            try {
                size = bos.headSize(bucket, parquetKey);
            } catch (ServiceException e) {
                // topic 不存在（404/NoSuchKey）属于正常业务分支：该路无数据，返回 null
                // 与 readTopicFrame 对缺失 topic 的语义对齐（前端标记整路 missing）
                if (e.getCode() == 404) {
                    result.add(null);
                    continue;
                }
                throw e;
            }
            result.add(new TopicLocation(bucket, parquetKey, size));
        }
        return result;
    }

    // ==================== Topic 列表 / 单帧读取 ====================

    @Override
    public List<TopicInfoVO> listTopics(String clipRoot, String version) {
        String[] bk = VizBosIo.parseBosUri(clipRoot);
        String bucket = bk[0];
        String stdPrefix = VizBosIo.joinKey(bk[1], "clip_standardization", version);
        String topicsPrefix = VizBosIo.joinKey(stdPrefix, "parsed", "topics");

        // 列举所有 data.parquet 对象（listObjects 分页拉取前缀下全部对象）
        List<VizBosIo.BosObjectLite> objects = bos.listObjects(bucket, topicsPrefix + "/");
        List<TopicInfoVO> result = new ArrayList<>();
        for (VizBosIo.BosObjectLite obj : objects) {
            if (!obj.key().endsWith("/data.parquet")) {
                continue;
            }
            // channel = 对象路径去掉 topicsPrefix/ 前缀 + 去掉 /data.parquet 后缀
            String rel = obj.key().substring(topicsPrefix.length() + 1);
            int slashIdx = rel.lastIndexOf("/data.parquet");
            if (slashIdx <= 0) {
                continue;
            }
            String channel = rel.substring(0, slashIdx);
            // BOS 场景下为避免对每个 parquet 都全量 GET，messageType 与 rows 暂返回 null/0
            // 前端可通过 /topic-frame 接口按需获取；如需精确行数可后续用 HEAD + footer Range GET
            result.add(new TopicInfoVO(channel, null, 0L));
        }
        result.sort((a, b) -> a.channel().compareTo(b.channel()));
        return result;
    }

    @Override
    public TopicFrameVO readTopicFrame(String clipRoot, String version, String topicPath, String frameId) {
        validateTopicPath(topicPath);
        String[] bk = VizBosIo.parseBosUri(clipRoot);
        String bucket = bk[0];
        String stdPrefix = VizBosIo.joinKey(bk[1], "clip_standardization", version);
        String parquetKey = VizBosIo.joinKey(stdPrefix, "parsed", "topics", topicPath, "data.parquet");

        String cacheKey = clipRoot + "::" + version + "::" + topicPath;
        String payloadJson = topicFrameCache.getPayload(cacheKey, frameId,
                () -> bos.getObject(bucket, parquetKey), parquetKey);
        if (payloadJson == null || payloadJson.isEmpty()) {
            return null;
        }
        JsonNode payload;
        try {
            payload = objectMapper.readTree(payloadJson);
        } catch (Exception e) {
            log.warn("[readTopicFrame][payload_json 反序列化失败 topic={} frameId={} err={}]", topicPath, frameId, e.getMessage());
            return null;
        }
        return new TopicFrameVO(frameId, frameId, null, payload);
    }

    // ==================== 私有：路径校验 / 路径解析（viewer 与 clip_standardization 双路由） ====================

    /** 校验 topicPath 防止路径穿越（仅允许字母数字下划线斜杠，禁止 .. 和绝对路径） */
    private static void validateTopicPath(String topicPath) {
        if (topicPath == null || topicPath.isEmpty()) {
            throw new ServiceException(400, "topicPath 不能为空");
        }
        if (!TOPIC_PATH_PATTERN.matcher(topicPath).matches()) {
            throw new ServiceException(400, "非法 topicPath: " + topicPath);
        }
        if (topicPath.contains("..")) {
            throw new ServiceException(400, "非法 topicPath（含 ..）: " + topicPath);
        }
    }

    /** 判断 clip_root 下是否存在 viewer 数据集（以 viewer/viewer_manifest.json 为哨兵） */
    private boolean hasViewer(String bucket, String key) {
        JsonNode manifest = bos.readJsonSafe(bucket, VizBosIo.joinKey(key, ViewerLayout.manifestRelPath()));
        return manifest != null && manifest.isObject();
    }

    /**
     * 解析成员 tar 的完整 BOS key：
     * viewer 引用（viewer/.../data.tar）相对 clip_root、不含版本；
     * 其余引用相对 clip_standardization/&lt;version&gt;。
     */
    private String resolveTarKey(String key, String version, String tarRelPath) {
        if (ViewerLayout.isViewerTar(tarRelPath)) {
            return VizBosIo.joinKey(key, tarRelPath);
        }
        return VizBosIo.joinKey(key, "clip_standardization", version, tarRelPath);
    }

    // ==================== 私有：parquet 索引加载（LRU + 并发去重） ====================

    private CompletableFuture<Map<String, TarMemberEntry>> loadIndex(String bucket, String tarKey) {
        String id = bucket + "/" + tarKey;
        CompletableFuture<Map<String, TarMemberEntry>> task = indexCache.computeIfAbsent(id,
                k -> CompletableFuture.supplyAsync(() -> parseIndex(bucket, tarKey), segmentExecutor));
        // 失败时仅在缓存值仍为该 task 时清除，避免误删 LRU 淘汰后重新缓存的新条目
        task.whenComplete((v, err) -> {
            if (err != null) {
                indexCache.remove(id, task);
            }
        });
        return task;
    }

    private Map<String, TarMemberEntry> parseIndex(String bucket, String tarKey) {
        String indexKey = ViewerLayout.indexOfTar(tarKey);
        long started = System.currentTimeMillis();
        byte[] bytes = bos.getObject(bucket, indexKey);
        Map<String, TarMemberEntry> index = tarIndexParquetReader.parse(bytes, indexKey);
        log.debug("[parseIndex][key={} members={} ms={}]", indexKey, index.size(),
                System.currentTimeMillis() - started);
        return index;
    }
}

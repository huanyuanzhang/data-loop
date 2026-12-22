package com.deepway.adc.data.management.service.viz.source;

import com.deepway.adc.data.management.controller.admin.viz.vo.DatasetIndexVO;
import com.deepway.adc.data.management.controller.admin.viz.vo.TopicFrameVO;
import com.deepway.adc.data.management.controller.admin.viz.vo.TopicInfoVO;
import com.deepway.adc.data.management.service.viz.DatasetIndexBuilder;
import com.deepway.adc.data.management.service.viz.ViewerLayout;
import com.deepway.adc.data.management.service.viz.tech.TarIndexParquetReader;
import com.deepway.adc.data.management.service.viz.tech.TopicFrameCache;
import com.deepway.adc.data.management.service.viz.tech.TopicParquetReader;
import com.deepway.adc.framework.common.exception.ServiceException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executor;
import java.util.regex.Pattern;
import java.util.stream.Stream;

/**
 * 本地 Clip 数据源
 *
 * <p>clipRoot 为本地磁盘上的 clip 根目录（含 clip_standardization/）。
 * 读 JSON 元数据，parquet 索引解析 member 偏移后用 RandomAccessFile
 * 精确读取 payload.tar 的某个成员字节区间。</p>
 */
@Component
@Slf4j
public class LocalClipSource implements ClipSource {

    /** index.parquet 缓存上限（每个 TAR 一个条目） */
    private static final int MAX_INDEX_CACHE = 64;

    /** topicPath 合法字符集（字母数字下划线斜杠），用于防路径穿越 */
    private static final Pattern TOPIC_PATH_PATTERN = Pattern.compile("^[a-zA-Z0-9_/]+$");

    private final ObjectMapper objectMapper;
    private final TarIndexParquetReader tarIndexParquetReader;
    private final TopicParquetReader topicParquetReader;
    private final TopicFrameCache topicFrameCache;
    private final Executor segmentExecutor;

    /** parquet 索引缓存：key = `${clipRoot}::${version}::${tarRelPath}` */
    private final Map<String, CompletableFuture<Map<String, TarMemberEntry>>> tarIndexCache =
            new ConcurrentHashMap<>();

    public LocalClipSource(ObjectMapper objectMapper, TarIndexParquetReader tarIndexParquetReader,
                           TopicParquetReader topicParquetReader,
                           TopicFrameCache topicFrameCache,
                           @Qualifier("vizSegmentExecutor") Executor segmentExecutor) {
        this.objectMapper = objectMapper;
        this.tarIndexParquetReader = tarIndexParquetReader;
        this.topicParquetReader = topicParquetReader;
        this.topicFrameCache = topicFrameCache;
        this.segmentExecutor = segmentExecutor;
    }

    // ==================== 版本 / profile ====================

    @Override
    public List<VersionInfo> listVersions(String clipRoot) {
        Path stdDir = Paths.get(clipRoot, "clip_standardization");
        List<String> versions = new ArrayList<>();
        try (Stream<Path> entries = Files.list(stdDir)) {
            entries.filter(Files::isDirectory)
                    .map(p -> p.getFileName().toString())
                    .filter(name -> !name.equals("fingerprints"))
                    .forEach(versions::add);
        } catch (Exception e) {
            throw new ServiceException(404, "clip_standardization 目录不存在");
        }

        JsonNode latest = readJsonLocal(stdDir.resolve("latest.json").toString());
        String latestVersion = latest == null ? null : latest.path("version").asText(null);

        List<VersionInfo> result = new ArrayList<>();
        for (String name : versions) {
            result.add(new VersionInfo(name, "clip_standardization/" + name, name.equals(latestVersion)));
        }
        return result;
    }

    @Override
    public ProfilesResult listProfiles(String clipRoot, String version) {
        JsonNode manifest = readJsonLocal(versionDir(clipRoot, version).resolve("clip_manifest.json").toString());
        return DatasetIndexBuilder.profilesFromManifest(manifest);
    }

    // ==================== 数据集索引 ====================

    @Override
    public DatasetIndexVO readIndex(String clipRoot, String version, String profile, List<String> topicChannels,
                                    JsonNode overrideCalib) {
        Path vd = versionDir(clipRoot, version);
        DatasetIndexBuilder.JsonReader readJson = relPath -> readJsonLocal(vd.resolve(relPath).toString());
        boolean hasViewer = readJsonLocal(Paths.get(clipRoot, ViewerLayout.manifestRelPath()).toString()) != null;
        return DatasetIndexBuilder.buildClipIndex(readJson, version, profile, hasViewer, topicChannels, overrideCalib);
    }

    // ==================== 成员字节读取 ====================

    @Override
    public MemberBytes readMemberBytes(String clipRoot, String version, String tarRelPath, String frameId) {
        Map<String, TarMemberEntry> index = loadTarIndex(clipRoot, version, tarRelPath).join();
        TarMemberEntry entry = index.get(String.valueOf(frameId));
        if (entry == null) {
            throw new ServiceException(404, String.format("TAR 成员不存在 (%s#%s)", tarRelPath, frameId));
        }
        Path tarPath = resolveTarPath(clipRoot, version, tarRelPath);
        byte[] buf = readLocalRange(tarPath, entry.start(), entry.size());
        return new MemberBytes(buf, memberContentType(entry.logicalPath()));
    }

    @Override
    public List<MemberBytes> readMembers(String clipRoot, String version, List<MemberRef> refs) {
        // 本地 IO 快、无逐次往返开销，逐个读取；单帧失败不影响同批其他帧
        List<CompletableFuture<MemberBytes>> futures = refs.stream()
                .<CompletableFuture<MemberBytes>>map(ref -> CompletableFuture.supplyAsync(
                        () -> {
                            try {
                                return readMemberBytes(clipRoot, version, ref.tar(), ref.frame());
                            } catch (Exception e) {
                                return null;
                            }
                        }, segmentExecutor))
                .toList();
        CompletableFuture.allOf(futures.toArray(new CompletableFuture[0])).join();
        List<MemberBytes> result = new ArrayList<>(refs.size());
        for (CompletableFuture<MemberBytes> f : futures) {
            result.add(f.join());
        }
        return result;
    }

    // ==================== Topic 列表 / 单帧读取 ====================

    @Override
    public List<TopicInfoVO> listTopics(String clipRoot, String version) {
        Path topicsDir = versionDir(clipRoot, version).resolve("parsed/topics");
        if (!Files.isDirectory(topicsDir)) {
            throw new ServiceException(404, "parsed/topics 目录不存在: " + version);
        }
        List<TopicInfoVO> result = new ArrayList<>();
        try (Stream<Path> walk = Files.walk(topicsDir)) {
            walk.filter(Files::isRegularFile)
                    .filter(p -> p.getFileName().toString().equals("data.parquet"))
                    .forEach(p -> {
                        Path rel = topicsDir.relativize(p.getParent());
                        String channel = rel.toString().replace('\\', '/');
                        try {
                            TopicParquetReader.TopicMeta meta = topicParquetReader.readMeta(p);
                            result.add(new TopicInfoVO(channel, meta.messageType(), meta.rows()));
                        } catch (Exception e) {
                            log.warn("[listTopics][parquet 元数据读取失败 channel={} err={}]", channel, e.getMessage());
                            // 元数据读取失败时仅记录 channel 和零行数，不阻断整体列表
                            result.add(new TopicInfoVO(channel, null, 0L));
                        }
                    });
        } catch (IOException e) {
            throw new ServiceException(500, "parsed/topics 目录扫描失败: " + version);
        }
        result.sort((a, b) -> a.channel().compareTo(b.channel()));
        return result;
    }

    @Override
    public TopicFrameVO readTopicFrame(String clipRoot, String version, String topicPath, String frameId) {
        validateTopicPath(topicPath);
        Path parquetPath = versionDir(clipRoot, version).resolve("parsed/topics").resolve(topicPath).resolve("data.parquet");
        if (!Files.isRegularFile(parquetPath)) {
            throw new ServiceException(404, "topic parquet 不存在: " + topicPath);
        }
        String cacheKey = clipRoot + "::" + version + "::" + topicPath;
        String payloadJson = topicFrameCache.getPayload(cacheKey, frameId,
                () -> Files.readAllBytes(parquetPath), parquetPath.toString());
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
        // 实际命中的 frame_id 从 payload 的 header 中无法稳定获取，这里返回查询 frameId；
        // 最近邻偏差由前端通过 payload 时间戳自行判断（payload_json 含 common_header.timestamp_sec）
        return new TopicFrameVO(frameId, frameId, null, payload);
    }

    // ==================== 私有：路径 / JSON ====================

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

    private static Path versionDir(String clipRoot, String version) {
        return Paths.get(clipRoot, "clip_standardization", version);
    }

    /** 解析成员 tar 的本地绝对路径：viewer 引用相对 clip_root，其余相对 clip_standardization/&lt;version&gt; */
    private static Path resolveTarPath(String clipRoot, String version, String tarRelPath) {
        if (ViewerLayout.isViewerTar(tarRelPath)) {
            return Paths.get(clipRoot, tarRelPath);
        }
        return versionDir(clipRoot, version).resolve(tarRelPath);
    }

    private JsonNode readJsonLocal(String path) {
        try {
            return objectMapper.readTree(Files.readAllBytes(Paths.get(path)));
        } catch (Exception e) {
            log.warn("[readJsonLocal][本地 JSON 读取失败 path={} err={}]", path, e.getMessage());
            return null;
        }
    }

    // ==================== 私有：parquet 索引加载（LRU + 并发去重） ====================

    private CompletableFuture<Map<String, TarMemberEntry>> loadTarIndex(
            String clipRoot, String version, String tarRelPath) {
        String id = clipRoot + "::" + version + "::" + tarRelPath;
        CompletableFuture<Map<String, TarMemberEntry>> task = tarIndexCache.computeIfAbsent(id,
                k -> CompletableFuture.supplyAsync(() -> parseTarIndex(clipRoot, version, tarRelPath),
                        segmentExecutor));
        // 失败时仅在缓存值仍为该 task 时清除，避免误删 LRU 淘汰后重新缓存的新条目
        task.whenComplete((v, err) -> {
            if (err != null) {
                tarIndexCache.remove(id, task);
            }
        });
        return task;
    }

    private Map<String, TarMemberEntry> parseTarIndex(String clipRoot, String version, String tarRelPath) {
        String indexRelPath = ViewerLayout.indexOfTar(tarRelPath);
        Path parquetPath = resolveTarPath(clipRoot, version, indexRelPath);
        byte[] bytes;
        try {
            bytes = Files.readAllBytes(parquetPath);
        } catch (IOException e) {
            throw new ServiceException(404, "index.parquet 不存在: " + indexRelPath);
        }
        return tarIndexParquetReader.parse(bytes, indexRelPath);
    }

    // ==================== 私有：本地文件区间读取 ====================

    /** 精确读取本地文件的 [start, start+size) 字节区间 */
    static byte[] readLocalRange(Path file, long start, long size) {
        byte[] buf = new byte[(int) size];
        try (RandomAccessFile raf = new RandomAccessFile(file.toFile(), "r")) {
            raf.seek(start);
            int off = 0;
            while (off < size) {
                int n = raf.read(buf, off, (int) size - off);
                if (n < 0) {
                    throw new ServiceException(500, String.format(
                            "读取长度不匹配：期望 %d，实际 %d (%s)", size, off, file));
                }
                off += n;
            }
            return buf;
        } catch (IOException e) {
            throw new ServiceException(500, "本地文件读取失败: " + file);
        }
    }

    /** 按 TAR 成员逻辑路径推断 HTTP Content-Type（与 Node 版一致） */
    public static String memberContentType(String logicalPath) {
        String lower = logicalPath.toLowerCase();
        if (lower.endsWith(".pcd")) {
            return "application/octet-stream";
        }
        if (lower.endsWith(".png")) {
            return "image/png";
        }
        if (lower.endsWith(".webp")) {
            return "image/webp";
        }
        return "image/jpeg";
    }
}

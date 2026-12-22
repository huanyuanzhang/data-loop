package com.deepway.adc.data.management.service.clip;

import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONObject;
import com.deepway.adc.data.management.dal.dataobject.clip.ClipFrameDO;
import com.deepway.adc.data.management.enums.clip.ClipFrameBackfillResultEnum;
import com.deepway.adc.data.management.repository.clip.ClipFrameRepository;
import com.deepway.adc.data.management.util.BosUtil;
import com.fasterxml.jackson.core.JsonFactory;
import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.core.JsonToken;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * CLIP 对齐帧索引 Service 实现。
 *
 * <p>异常口径：可预期的「没有产物」（缺字段、latest.json / index.json 不存在、帧号为空）只记日志按跳过处理；
 * BOS 鉴权失败、网络中断、数据库故障这类意外异常两个方法都原样抛出——消息链路交给消费者分支的兜底 catch 记 error
 * （不参与重投决策），刷数链路交给编排层的单条 catch 计入 {@link ClipFrameBackfillResultEnum#FAILED}（不让一条坏数据中断整批）。</p>
 */
@Service
@Slf4j
public class ClipFrameServiceImpl implements ClipFrameService {

    /** index.json 相对 clip_path 的固定位置，占位依次为 standardization_version、对齐 profile。 */
    private static final String INDEX_RELATIVE_PATH_TEMPLATE = "clip_standardization/%s/aligned/%s/index.json";
    /** latest.json 相对 clip_path 的固定位置，刷数链路据此取当前生效的标准化版本。 */
    private static final String LATEST_RELATIVE_PATH = "clip_standardization/latest.json";
    /** 要取的对齐 profile 目录名。 */
    private static final String ALIGNMENT_PROFILE_LABEL_10HZ = "label_10hz";
    private static final String PATH_SEPARATOR = "/";
    /** index.json 字段名。frame_id 取帧级那个；channels 下每个通道还有一个同名键，不是本链路要取的。 */
    private static final String FIELD_FRAMES = "frames";
    private static final String FIELD_FRAME_ID = "frame_id";
    private static final String FIELD_FRAME_COUNT = "frame_count";
    /** latest.json 字段名：当前生效的标准化版本号。 */
    private static final String FIELD_VERSION = "version";
    /** index.json 没写 frame_count 时的占位值，用于跳过对账告警。 */
    private static final int FRAME_COUNT_ABSENT = -1;
    /** 两条链路都没有登录用户，审计列写死系统标识，避免 NOT NULL 违约。 */
    private static final String SYSTEM_OPERATOR = "system";

    /** index.json 实测约 3.6MB（300 帧 × 约 40 通道全展开），全程流式解析，不建对象树也不生成整文字符串。 */
    private static final JsonFactory JSON_FACTORY = new JsonFactory();

    @Resource
    private BosUtil bosUtil;
    @Resource
    private ClipFrameRepository clipFrameRepository;

    @Override
    public void saveClipFrames(String clipNo, String clipPath, String standardizationVersion, String traceTag) {
        if (!StringUtils.hasText(clipNo) || !StringUtils.hasText(clipPath) || !StringUtils.hasText(standardizationVersion)) {
            log.warn("[saveClipFrames] 缺 clip_no / clip_path / standardization_version，跳过，traceTag={}, clipNo={}, clipPath={}, version={}", traceTag, clipNo, clipPath, standardizationVersion);
            return;
        }
        String indexUri = buildIndexUri(clipPath, standardizationVersion);
        byte[] indexJson = bosUtil.getBytesIfPresent(indexUri);
        if (indexJson == null) {
            log.warn("[saveClipFrames] index.json 读取不到，跳过，traceTag={}, clipNo={}, uri={}", traceTag, clipNo, indexUri);
            return;
        }
        List<String> frameIds = parseFrameIds(indexJson, clipNo);
        if (frameIds.isEmpty()) {
            log.warn("[saveClipFrames] index.json 里没取到任何帧级 frame_id，不落库，traceTag={}, clipNo={}, uri={}", traceTag, clipNo, indexUri);
            return;
        }
        saveOrUpdate(clipNo, standardizationVersion, frameIds, traceTag);
    }

    @Override
    public ClipFrameBackfillResultEnum backfillClipFrames(String clipNo, String clipPath, String fallbackVersion, String traceTag) {
        if (!StringUtils.hasText(clipPath)) {
            log.warn("[backfillClipFrames] dm_clip.clip_path 为空，跳过，traceTag={}, clipNo={}", traceTag, clipNo);
            return ClipFrameBackfillResultEnum.CLIP_PATH_MISSING;
        }
        String version = resolveVersionFromLatest(clipPath, clipNo, traceTag);
        ClipFrameBackfillResultEnum result = ClipFrameBackfillResultEnum.SAVED;
        if (!StringUtils.hasText(version)) {
            if (!StringUtils.hasText(fallbackVersion)) {
                log.warn("[backfillClipFrames] latest.json 取不到版本且 dm_clip 上也没有可回退的版本，跳过，traceTag={}, clipNo={}, clipPath={}", traceTag, clipNo, clipPath);
                return ClipFrameBackfillResultEnum.VERSION_MISSING;
            }
            log.info("[backfillClipFrames] latest.json 取不到版本，回退 dm_clip.standardization_version，traceTag={}, clipNo={}, version={}", traceTag, clipNo, fallbackVersion);
            version = fallbackVersion;
            result = ClipFrameBackfillResultEnum.SAVED_BY_FALLBACK;
        }
        String indexUri = buildIndexUri(clipPath, version);
        byte[] indexJson = bosUtil.getBytesIfPresent(indexUri);
        if (indexJson == null) {
            log.warn("[backfillClipFrames] index.json 不存在，跳过，traceTag={}, clipNo={}, uri={}", traceTag, clipNo, indexUri);
            return ClipFrameBackfillResultEnum.INDEX_MISSING;
        }
        List<String> frameIds = parseFrameIds(indexJson, clipNo);
        if (frameIds.isEmpty()) {
            log.warn("[backfillClipFrames] index.json 里没取到任何帧级 frame_id，跳过，traceTag={}, clipNo={}, uri={}", traceTag, clipNo, indexUri);
            return ClipFrameBackfillResultEnum.FRAME_EMPTY;
        }
        saveOrUpdate(clipNo, version, frameIds, traceTag);
        return result;
    }

    /** 读 {clip_path}/clip_standardization/latest.json 的 version；对象不存在或解析不出版本时返回 null，由调用方决定回退。 */
    private String resolveVersionFromLatest(String clipPath, String clipNo, String traceTag) {
        String latestUri = buildClipRoot(clipPath) + LATEST_RELATIVE_PATH;
        byte[] latestJson = bosUtil.getBytesIfPresent(latestUri);
        if (latestJson == null) {
            log.warn("[resolveVersionFromLatest] latest.json 不存在，traceTag={}, clipNo={}, uri={}", traceTag, clipNo, latestUri);
            return null;
        }
        // latest.json 只有百来字节（schema_version / version / path / clip_no / manifest_sha256），直接建对象树，不必流式。
        JSONObject latest = JSON.parseObject(new String(latestJson, StandardCharsets.UTF_8));
        String version = latest == null ? null : latest.getString(FIELD_VERSION);
        if (!StringUtils.hasText(version)) {
            log.warn("[resolveVersionFromLatest] latest.json 里没有 version，traceTag={}, clipNo={}, uri={}", traceTag, clipNo, latestUri);
            return null;
        }
        return version;
    }

    /** 拼 BOS 全路径：clip_path 补齐尾斜杠后接 clip_standardization/{version}/aligned/label_10hz/index.json。 */
    private String buildIndexUri(String clipPath, String version) {
        return buildClipRoot(clipPath) + String.format(INDEX_RELATIVE_PATH_TEMPLATE, version, ALIGNMENT_PROFILE_LABEL_10HZ);
    }

    /** dm_clip.clip_path 入库时被统一成 bos:/ 单斜杠，历史数据里也可能有 bos://，这里只负责补尾斜杠，前缀交给 BosUtil 兼容。 */
    private String buildClipRoot(String clipPath) {
        return clipPath.endsWith(PATH_SEPARATOR) ? clipPath : clipPath + PATH_SEPARATOR;
    }

    /**
     * 流式取 frames[].frame_id（帧级），保持文件里的原顺序、不去重。
     *
     * <p>每帧下的 channels 子树（约 40 个通道，各自还有一个同名 frame_id）用 skipChildren 整块跳过：
     * 既不建节点，也从根上排除误取通道级帧号的可能。解析失败只打字节数，不把 3.6MB 全文刷进日志。</p>
     */
    private List<String> parseFrameIds(byte[] indexJson, String clipNo) {
        List<String> frameIds = new ArrayList<>();
        int declaredFrameCount = FRAME_COUNT_ABSENT;
        try (JsonParser parser = JSON_FACTORY.createParser(indexJson)) {
            if (parser.nextToken() != JsonToken.START_OBJECT) {
                log.warn("[parseFrameIds] index.json 根节点不是对象，clipNo={}", clipNo);
                return List.of();
            }
            while (parser.nextToken() == JsonToken.FIELD_NAME) {
                String fieldName = parser.currentName();
                parser.nextToken();
                if (FIELD_FRAMES.equals(fieldName)) {
                    collectFrameIds(parser, frameIds);
                } else if (FIELD_FRAME_COUNT.equals(fieldName)) {
                    declaredFrameCount = parser.getValueAsInt(FRAME_COUNT_ABSENT);
                } else {
                    parser.skipChildren();
                }
            }
        } catch (Exception e) {
            log.error("[parseFrameIds] index.json 解析失败，clipNo={}, bodyLength={}", clipNo, indexJson.length, e);
            return List.of();
        }
        if (frameIds.isEmpty()) {
            log.warn("[parseFrameIds] index.json 的 frames 里没有任何帧级 frame_id，clipNo={}", clipNo);
        } else if (declaredFrameCount != FRAME_COUNT_ABSENT && declaredFrameCount != frameIds.size()) {
            log.warn("[parseFrameIds] index.json 声明 frame_count={} 与实际取到的帧号数 {} 不一致，clipNo={}", declaredFrameCount, frameIds.size(), clipNo);
        }
        return frameIds;
    }

    /** parser 停在 frames 的 START_ARRAY 上：逐帧进对象，只读帧级 frame_id，其余字段（含 channels）整块跳过。 */
    private void collectFrameIds(JsonParser parser, List<String> frameIds) throws IOException {
        while (parser.nextToken() == JsonToken.START_OBJECT) {
            while (parser.nextToken() == JsonToken.FIELD_NAME) {
                String frameField = parser.currentName();
                parser.nextToken();
                if (FIELD_FRAME_ID.equals(frameField)) {
                    String frameId = parser.getValueAsString();
                    if (StringUtils.hasText(frameId)) {
                        frameIds.add(frameId);
                    }
                } else {
                    parser.skipChildren();
                }
            }
        }
    }

    /** 一个 CLIP 一行：有则覆盖帧号与版本，无则新增；并发新增撞唯一键时转覆盖。 */
    private void saveOrUpdate(String clipNo, String version, List<String> frameIds, String traceTag) {
        ClipFrameDO existing = clipFrameRepository.selectByClipNo(clipNo);
        if (existing != null) {
            clipFrameRepository.updateById(buildUpdate(existing.getId(), version, frameIds));
            log.info("[saveClipFrames] 帧索引已覆盖，traceTag={}, clipNo={}, version={}, frameCount={}", traceTag, clipNo, version, frameIds.size());
            return;
        }
        ClipFrameDO record = new ClipFrameDO();
        record.setClipNo(clipNo);
        record.setStandardizationVersion(version);
        record.setFrameIds(frameIds);
        record.setCreator(SYSTEM_OPERATOR);
        record.setUpdater(SYSTEM_OPERATOR);
        try {
            clipFrameRepository.insert(record);
        } catch (DuplicateKeyException e) {
            ClipFrameDO concurrent = clipFrameRepository.selectByClipNo(clipNo);
            if (concurrent == null) {
                throw e;
            }
            clipFrameRepository.updateById(buildUpdate(concurrent.getId(), version, frameIds));
            log.info("[saveClipFrames] 帧索引并发新增撞唯一键，转覆盖，traceTag={}, clipNo={}, version={}, frameCount={}", traceTag, clipNo, version, frameIds.size());
            return;
        }
        log.info("[saveClipFrames] 帧索引已落库，traceTag={}, clipNo={}, version={}, frameCount={}", traceTag, clipNo, version, frameIds.size());
    }

    /** 覆盖更新只带 id 与变更列：updater 显式写系统标识，update_time 交给审计填充，避免旧行的更新人被沿用。 */
    private ClipFrameDO buildUpdate(Long id, String version, List<String> frameIds) {
        ClipFrameDO update = new ClipFrameDO();
        update.setId(id);
        update.setStandardizationVersion(version);
        update.setFrameIds(frameIds);
        update.setUpdater(SYSTEM_OPERATOR);
        return update;
    }
}

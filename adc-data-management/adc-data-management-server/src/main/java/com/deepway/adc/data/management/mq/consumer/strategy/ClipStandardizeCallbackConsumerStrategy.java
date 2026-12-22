package com.deepway.adc.data.management.mq.consumer.strategy;

import cn.hutool.core.util.StrUtil;
import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONArray;
import com.alibaba.fastjson.JSONObject;
import com.deepway.adc.data.management.dal.dataobject.clip.ArtifactDO;
import com.deepway.adc.data.management.dal.dataobject.clip.ClipDO;
import com.deepway.adc.data.management.dal.dataobject.slice.SliceDataDO;
import com.deepway.adc.data.management.dal.redis.RedisKeyConstants;
import com.deepway.adc.data.management.enums.clip.ArtifactStatusEnum;
import com.deepway.adc.data.management.enums.clip.ClipArtifactTypeEnum;
import com.deepway.adc.data.management.enums.clip.ClipCutSourceTypeEnum;
import com.deepway.adc.data.management.enums.clip.ClipLifecycleStatusEnum;
import com.deepway.adc.data.management.enums.clip.ClipProcessStatusEnum;
import com.deepway.adc.data.management.enums.clip.ClipQualityStatusEnum;
import com.deepway.adc.data.management.enums.clip.ClipSourceTypeEnum;
import com.deepway.adc.data.management.enums.pipeline.PipelineInstanceStatusEnum;
import com.deepway.adc.data.management.framework.biz.config.DataBizProperties;
import com.deepway.adc.data.management.framework.datalake.DataLakeTenantResolver;
import com.deepway.adc.data.management.framework.datalake.config.DataLakeProperties;
import com.deepway.adc.data.management.service.clip.ArtifactService;
import com.deepway.adc.data.management.service.clip.ClipFrameService;
import com.deepway.adc.data.management.service.clip.ClipService;
import com.deepway.adc.data.management.service.pipeline.response.PipelineCallBackResponse;
import com.deepway.adc.data.management.service.slice.SliceDataService;
import com.deepway.adc.framework.tenant.core.context.TenantContextHolder;
import jakarta.annotation.Resource;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.rocketmq.client.apis.consumer.ConsumeResult;
import org.apache.rocketmq.client.apis.message.MessageView;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.math.BigInteger;
import java.math.RoundingMode;
import java.nio.ByteBuffer;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.concurrent.TimeUnit;

/**
 * Clip标准化流水线回调消费策略
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class ClipStandardizeCallbackConsumerStrategy implements DataLakeEventConsumerStrategy {

    private static final long NANOS_PER_SECOND = 1_000_000_000L;

    private final DataLakeProperties dataLakeProperties;
    private final DataLakeTenantResolver dataLakeTenantResolver;
    private final DataBizProperties dataBizProperties;
    private final ClipService clipService;
    private final ArtifactService artifactService;
    private final RedissonClient redissonClient;
    private final SliceDataService sliceDataService;

    /** 帧索引旁路分支，不参与主链路的构造依赖，按项目规范用字段注入。 */
    @Resource
    private ClipFrameService clipFrameService;

    @Override
    public String getTag() {
        return dataLakeProperties.getMqTagClipStandardizeCallBack();
    }

    @Override
    public ConsumeResult consume(MessageView messageView) {
        try {
            ByteBuffer bodyBuffer = messageView.getBody();
            byte[] bodyBytes = new byte[bodyBuffer.remaining()];
            bodyBuffer.get(bodyBytes);
            PipelineCallBackResponse message = JSON.parseObject(bodyBytes, PipelineCallBackResponse.class);

            log.info("ClipStandardizeCallbackConsumer,开始消费,instanceCode:{}, status:{},message:{}",
                    message.getInstanceCode(), message.getStatus(), JSONObject.toJSONString(message));

            JSONObject inputs = message.getInputs();

            if (message.getInputs() == null) {
                log.error("ClipStandardizeCallbackConsumer,inputs为空,instanceCode:{}", message.getInstanceCode());
                return ConsumeResult.SUCCESS;
            }

            JSONObject outputs = message.getOutputs();

            // 优先使用input中的租户ID，没有则默认L4租户
            Long tenantId = dataLakeTenantResolver.resolveCallbackTenantId(inputs.getLong("tenant_id"));
            TenantContextHolder.setTenantId(tenantId);

            if (!PipelineInstanceStatusEnum.SUCCEEDED.getStatus().equalsIgnoreCase(message.getStatus())) {
                log.info("ClipStandardizeCallbackConsumer,流水线未成功,跳过,instanceCode:{}, status:{},mqMessageId:{}",
                        message.getInstanceCode(), message.getStatus(), messageView.getMessageId());
                // 更新Clip状态为标准化失败
                String clipNoForFail = getClipNo(inputs, outputs);
                if (StrUtil.isNotBlank(clipNoForFail)) {
                    updateClipProcessStatus(clipNoForFail, ClipProcessStatusEnum.STANDARDIZE_FAILED);
                }
                return ConsumeResult.SUCCESS;
            }

            if (outputs == null) {
                log.error("ClipStandardizeCallbackConsumer,outputs为空,instanceCode:{}", message.getInstanceCode());
                return ConsumeResult.SUCCESS;
            }

            String clipNo = getClipNo(inputs, outputs);
            if (StrUtil.isBlank(clipNo)) {
                log.error("ClipStandardizeCallbackConsumer,clip_no为空,instanceCode:{}", message.getInstanceCode());
                return ConsumeResult.SUCCESS;
            }

            ClipDO clipDO = clipService.getByClipNo(clipNo);
            if (clipDO == null) {
                // 临时刷数据场景：标准化回调可能先于切片段回调到达，inputs.offline=true 时由本条消息补注册 Clip 与 raw_segment。
                // 刷数据方无法在 input 中组装这些业务字段，统一从 output.clip_info 读取。
                if (isOffline(inputs)) {
                    clipDO = registerOfflineClip(outputs, clipNo, tenantId, message);
                }
            }
            if (clipDO == null) {
                log.error("ClipStandardizeCallbackConsumer,未找到Clip记录,clipNo:{}", clipNo);
                return ConsumeResult.FAILURE;
            }

            JSONArray artifacts = outputs.getJSONArray("artifacts");
            if (artifacts == null || artifacts.isEmpty()) {
                log.warn("ClipStandardizeCallbackConsumer,outputs.artifacts为空,clipNo:{}", clipNo);
                return ConsumeResult.SUCCESS;
            }
            String standardizationVersion = outputs.getString("standardization_version");
            String standardizationFingerprint = outputs.getString("standardization_fingerprint");
            ArtifactDO rawSegmentArtifact = artifactService.getByClipIdAndType(
                    clipDO.getId(), ClipArtifactTypeEnum.RAW_SEGMENT.getType());

            int insertCount = 0;
            for (int i = 0; i < artifacts.size(); i++) {
                JSONObject artifactJson = artifacts.getJSONObject(i);
                if (processArtifact(artifactJson, clipDO, rawSegmentArtifact, standardizationVersion, message, tenantId)) {
                    insertCount++;
                }
            }

            log.info("ClipStandardizeCallbackConsumer,消费完成,clipNo:{}, artifactCount:{}, inserted:{}",
                    clipNo, artifacts.size(), insertCount);

            // 更新Clip状态为已标准化
            clipDO.setProcessStatus(ClipProcessStatusEnum.STANDARDIZED.getStatus());
            if (StrUtil.isNotBlank(standardizationVersion)) {
                clipDO.setStandardizationVersion(standardizationVersion);
            }
            if (StrUtil.isNotBlank(standardizationFingerprint)) {
                clipDO.setStandardizationFingerprint(standardizationFingerprint);
            }
            clipService.updateClipById(clipDO);

            // 标准化完成后触发相机有损压缩流水线（输入 clip_no/clip_path）；
            // 触发失败不重投不兜底，仅记日志，不影响标准化回调主链路的消费结果
            triggerCameraLossyPipeline(clipDO);

            // 帧索引分支与产物落库、Clip 状态更新没有任何关联，只共用这条消息，因此放在主链路全部成功之后独立执行，成败都不改消费结果。
            saveClipFrames(clipNo, clipDO, message.getInstanceCode());

            return ConsumeResult.SUCCESS;
        } catch (Exception e) {
            log.error("ClipStandardizeCallbackConsumer,消费失败,messageId:{}, error:{}",
                    messageView.getMessageId(), e.getMessage(), e);
            return ConsumeResult.FAILURE;
        } finally {
            TenantContextHolder.clear();
        }
    }

    /**
     * clip_no 优先从 inputs 取，取不到（为空）时从 outputs 兜底获取
     */
    private String getClipNo(JSONObject inputs, JSONObject outputs) {
        String clipNo = inputs.getString("clip_no");
        if (StrUtil.isBlank(clipNo) && outputs != null) {
            clipNo = outputs.getString("clip_no");
        }
        return clipNo;
    }

    /**
     * 帧索引旁路：下载 label_10hz/index.json 取帧级 frame_id 落 dm_clip_frame。
     */
    private void saveClipFrames(String clipNo, ClipDO clipDO, String instanceCode) {
        try {
            clipFrameService.saveClipFrames(clipNo, clipDO.getClipPath(), clipDO.getStandardizationVersion(), instanceCode);
        } catch (Exception e) {
            log.error("ClipStandardizeCallbackConsumer,帧索引落库失败（不影响主链路，不触发重投）,clipNo:{}, instanceCode:{}, error:{}",
                    clipNo, instanceCode, e.getMessage(), e);
        }
    }
    /**
     * 触发相机有损压缩流水线：输入 clip_no/clip_path，租户取 clip.tenantId；
     * @Retryable 重试耗尽返回 false，这里吞掉失败仅记日志，不兜底、不影响主链路消费结果
     */
    private void triggerCameraLossyPipeline(ClipDO clipDO) {
        try {
            boolean success = clipService.triggerCameraLossy(clipDO);
            if (!success) {
                log.error("ClipStandardizeCallbackConsumer,触发相机有损压缩流水线失败,clipNo:{}", clipDO.getClipNo());
            }
        } catch (Exception e) {
            log.error("ClipStandardizeCallbackConsumer,触发相机有损压缩流水线异常,clipNo:{}, error:{}",
                    clipDO.getClipNo(), e.getMessage(), e);
        }
    }

    private boolean processArtifact(JSONObject artifactJson, ClipDO clipDO,
                                    ArtifactDO rawSegmentArtifact,
                                    String standardizationVersion, PipelineCallBackResponse message, Long tenantId) {
        String path = artifactJson.getString("path");
        if (StrUtil.isBlank(path)) {
            log.warn("ClipStandardizeCallbackConsumer,artifact path为空,跳过");
            return false;
        }

        String type = artifactJson.getString("type");
        String name = artifactJson.getString("name");

        // 分布式锁：按clipId+type+name加锁，保证同一产物的版本更新串行执行
        String lockKey = RedisKeyConstants.LOCK_CLIP_STANDARDIZE_ARTIFACT_PREFIX + clipDO.getId() + ":" + type + ":" + name;
        RLock lock = redissonClient.getLock(lockKey);
        boolean locked;
        try {
            locked = lock.tryLock(5, 30, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            log.error("ClipStandardizeCallbackConsumer,获取锁被中断,lockKey:{}", lockKey, e);
            return false;
        }

        if (!locked) {
            log.warn("ClipStandardizeCallbackConsumer,获取锁失败,稍后重试,lockKey:{}", lockKey);
            throw new RuntimeException("获取分布式锁失败: " + lockKey);
        }

        try {
            ArtifactDO artifactDO = new ArtifactDO();
            artifactDO.setArtifactType(type);
            artifactDO.setArtifactName(name);
            artifactDO.setStorageUri(path);
            artifactDO.setStorageFormat(artifactJson.getString("format"));
            artifactDO.setSizeBytes(artifactJson.getLong("size_bytes"));
            artifactDO.setChecksum(artifactJson.getString("checksum"));
            artifactDO.setClipId(clipDO.getId());
            artifactDO.setPipelineInstanceId(message.getPipelineInstanceId());
            artifactDO.setPipelineInstanceCode(message.getInstanceCode());
            //目前使用流水线实例编码作为生产者版本
            artifactDO.setProducerVersion(StrUtil.isNotEmpty(standardizationVersion) ? standardizationVersion : message.getInstanceCode());
            artifactDO.setStatus(ArtifactStatusEnum.AVAILABLE.getStatus());
            JSONObject metadata = artifactJson.getJSONObject("metadata");
            if (metadata != null) {
                artifactDO.setMetadata(metadata.toJSONString());
            }
            artifactDO.setTenantId(tenantId);
            artifactDO.setCreator("clip-standardize-callback");
            artifactDO.setUpdater("clip-standardize-callback");

            // 在锁内调用事务方法，保证事务提交后才释放锁
            Long artifactId = artifactService.replaceArtifactWithLineage(artifactDO, rawSegmentArtifact);
            log.info("ClipStandardizeCallbackConsumer,处理Artifact完成,clipId:{}, type:{}, name:{}, id:{}",
                    clipDO.getId(), type, name, artifactId);
            return true;
        } finally {
            if (lock.isHeldByCurrentThread()) {
                lock.unlock();
            }
        }
    }

    /**
     * 离线（临时刷数据）标记：仅 inputs.offline=true 时才允许补注册，正常链路行为不变。
     */
    private boolean isOffline(JSONObject inputs) {
        return Boolean.TRUE.equals(inputs.getBoolean("offline"));
    }

    /**
     * offline=true 且 Clip 未注册时，按 outputs.clip_info 中的切片段字段补注册 Clip 与 raw_segment 产物。
     * <p>
     * 刷数据场景无法在 input 中组装业务参数，因此统一放在输出的 clip_info 对象里：
     * clip_path、vehicle_id、source_type、source_ref_id、cut_source_type、cut_source_id、anchor_time_ns、
     * start_ns、end_ns、time_window，以及 raw_segment_path、raw_segment_format、size_bytes、checksum、
     * topic_count、message_count（raw_segment 字段建议放在 clip_info.raw_segment 子对象）。
     * <p>
     * raw_segment_path 是 raw_segment 目录（不带文件名），原样写入产物 storage_uri；
     * ebag 交付路径由该目录拼接 {clip_no}.ebag 得到（与仿真导出逻辑一致）。
     * <p>
     * clip 字段读取 clip_info 顶层，缺失时回退 clip_info.clip；并发重复注册以库中已存在记录为准。
     */
    private ClipDO registerOfflineClip(JSONObject outputs, String clipNo, Long tenantId,
                                       PipelineCallBackResponse message) {
        JSONObject clipInfo = outputs.getJSONObject("clip_info");
        if (clipInfo == null) {
            log.error("ClipStandardizeCallbackConsumer,offline补注册缺少outputs.clip_info,clipNo:{}", clipNo);
            return null;
        }
        JSONObject clipJson = clipInfo.getJSONObject("clip");
        String clipPath = readString(clipInfo, clipJson, "clip_path");
        if (StrUtil.isBlank(clipPath)) {
            log.error("ClipStandardizeCallbackConsumer,offline补注册缺少clip_path,clipNo:{}, clipInfo:{}",
                    clipNo, clipInfo.toJSONString());
            return null;
        }

        Long startNs = readLong(clipInfo, clipJson, "start_ns");
        Long endNs = readLong(clipInfo, clipJson, "end_ns");

        String vehicleId = readString(clipInfo, clipJson, "vehicle_id");
        String sourceType = readString(clipInfo, clipJson, "source_type");
        String sourceRefId = readString(clipInfo, clipJson, "source_ref_id");
        String cutSourceType = readString(clipInfo, clipJson, "cut_source_type");
        String cutSourceId = readString(clipInfo, clipJson, "cut_source_id");

        ClipDO clipDO = new ClipDO();
        clipDO.setClipNo(clipNo);
        clipDO.setVehicleId(vehicleId);
        clipDO.setSourceType(sourceType);
        clipDO.setSourceRefId(sourceRefId);
        clipDO.setCutSourceType(cutSourceType);
        clipDO.setCutSourceId(cutSourceId);
        // 与切片段回调保持一致：PINGCODE 来源且来自切片数据时，反查一次 pingCodeId 冗余存储
        if (ClipSourceTypeEnum.PINGCODE.getType().equals(sourceType)
                && ClipCutSourceTypeEnum.SLICE_DATA.getType().equals(cutSourceType)
                && StrUtil.isNotBlank(cutSourceId)) {
            SliceDataDO sliceData = sliceDataService.getBySliceDataNo(cutSourceId);
            if (sliceData != null) {
                clipDO.setPingCodeId(sliceData.getPingCodeId());
            }
        }
        clipDO.setStartTimeNs(startNs);
        clipDO.setEndTimeNs(endNs);
        if (startNs != null) {
            clipDO.setStartTime(nanosToLocalDateTime(startNs));
        }
        if (endNs != null) {
            clipDO.setEndTime(nanosToLocalDateTime(endNs));
        }
        if (startNs != null && endNs != null) {
            long durationNs = endNs - startNs;
            BigDecimal secDecimal = new BigDecimal(BigInteger.valueOf(durationNs))
                    .divide(BigDecimal.valueOf(NANOS_PER_SECOND), 0, RoundingMode.HALF_UP);
            clipDO.setDurationSec(secDecimal.intValue());
        }
        clipDO.setClipPath(clipPath);
        clipDO.setProcessStatus(ClipProcessStatusEnum.SEGMENTED.getStatus());
        clipDO.setQualityStatus(ClipQualityStatusEnum.UNKNOWN.getStatus());
        clipDO.setLifecycleStatus(ClipLifecycleStatusEnum.ACTIVE.getStatus());

        Long anchorTimeNs = readLong(clipInfo, clipJson, "anchor_time_ns");
        JSONObject clipMetaDataJson = new JSONObject();
        if (anchorTimeNs != null) {
            JSONObject anchorJson = new JSONObject();
            anchorJson.put("type", sourceType);
            anchorJson.put("ref_id", sourceRefId);
            anchorJson.put("time_ns", anchorTimeNs);
            clipMetaDataJson.put("anchor", anchorJson);
        }
        JSONObject timeWindow = clipJson != null ? clipJson.getJSONObject("time_window") : null;
        if (timeWindow == null) {
            timeWindow = clipInfo.getJSONObject("time_window");
        }
        if (timeWindow != null) {
            clipMetaDataJson.put("window", timeWindow);
        }
        if (!clipMetaDataJson.isEmpty()) {
            clipDO.setMetadata(clipMetaDataJson.toJSONString());
        }

        clipDO.setTenantId(tenantId);
        clipDO.setCreator("clip-standardize-callback-offline");
        clipDO.setUpdater("clip-standardize-callback-offline");

        try {
            clipService.createClip(clipDO);
            log.info("ClipStandardizeCallbackConsumer,offline补注册Clip成功,clipNo:{}, id:{}",
                    clipNo, clipDO.getId());
        } catch (DuplicateKeyException e) {
            // 并发重复注册：以库中已存在的记录为准，继续走主链路
            log.info("ClipStandardizeCallbackConsumer,offline补注册Clip已被并发写入,读取库中记录,clipNo:{}", clipNo);
            return clipService.getByClipNo(clipNo);
        }

        registerOfflineRawSegment(clipInfo, clipDO, tenantId, message);
        return clipDO;
    }

    /**
     * 补注册 raw_segment 产物（幂等）：已存在则跳过，并发插入冲突按已存在处理。
     * <p>
     * raw_segment_path 是 raw_segment 目录（不带文件名），原样写入 storage_uri；
     * raw_segment_path / raw_segment_format / size_bytes / checksum 优先取 clip_info.raw_segment，
     * 缺失时回退 clip_info 顶层；raw_segment 的时间与统计信息只取 clip_info.raw_segment，
     * 避免与 clip 自身的 start_ns / end_ns 混淆。
     */
    private void registerOfflineRawSegment(JSONObject clipInfo, ClipDO clipDO, Long tenantId,
                                           PipelineCallBackResponse message) {
        JSONObject rawJson = clipInfo.getJSONObject("raw_segment");
        String path = rawJson != null ? readString(rawJson, clipInfo, "raw_segment_path")
                : clipInfo.getString("raw_segment_path");
        if (StrUtil.isBlank(path)) {
            log.warn("ClipStandardizeCallbackConsumer,offline补注册缺少raw_segment_path,跳过产物登记,clipNo:{}",
                    clipDO.getClipNo());
            return;
        }
        ArtifactDO existing = artifactService.getByClipIdAndType(
                clipDO.getId(), ClipArtifactTypeEnum.RAW_SEGMENT.getType());
        if (existing != null) {
            log.info("ClipStandardizeCallbackConsumer,offline补注册raw_segment产物已存在,跳过,clipNo:{}",
                    clipDO.getClipNo());
            return;
        }

        ArtifactDO artifactDO = new ArtifactDO();
        artifactDO.setArtifactType(ClipArtifactTypeEnum.RAW_SEGMENT.getType());
        artifactDO.setArtifactName(clipDO.getClipNo());
        artifactDO.setStorageUri(path);
        artifactDO.setStorageFormat(rawJson != null ? readString(rawJson, clipInfo, "raw_segment_format")
                : clipInfo.getString("raw_segment_format"));
        artifactDO.setSizeBytes(rawJson != null ? readLong(rawJson, clipInfo, "size_bytes")
                : clipInfo.getLong("size_bytes"));
        artifactDO.setChecksum(rawJson != null ? readString(rawJson, clipInfo, "checksum")
                : clipInfo.getString("checksum"));
        artifactDO.setClipId(clipDO.getId());
        artifactDO.setPipelineInstanceId(message.getPipelineInstanceId());
        artifactDO.setPipelineInstanceCode(message.getInstanceCode());
        artifactDO.setProducerVersion(message.getInstanceCode());
        artifactDO.setStatus(ArtifactStatusEnum.AVAILABLE.getStatus());

        JSONObject metadata = new JSONObject();
        if (rawJson != null) {
            Long rawStartNs = rawJson.getLong("start_ns");
            Long rawEndNs = rawJson.getLong("end_ns");
            Long topicCount = rawJson.getLong("topic_count");
            Long messageCount = rawJson.getLong("message_count");
            if (rawStartNs != null) {
                metadata.put("start_ns", rawStartNs);
            }
            if (rawEndNs != null) {
                metadata.put("end_ns", rawEndNs);
            }
            if (topicCount != null) {
                metadata.put("topic_count", topicCount);
            }
            if (messageCount != null) {
                metadata.put("message_count", messageCount);
            }
        }
        if (!metadata.isEmpty()) {
            artifactDO.setMetadata(metadata.toJSONString());
        }

        artifactDO.setTenantId(tenantId);
        artifactDO.setCreator("clip-standardize-callback-offline");
        artifactDO.setUpdater("clip-standardize-callback-offline");

        try {
            artifactService.createArtifact(artifactDO);
            log.info("ClipStandardizeCallbackConsumer,offline补注册raw_segment产物成功,clipNo:{}, path:{}",
                    clipDO.getClipNo(), path);
        } catch (DuplicateKeyException e) {
            log.info("ClipStandardizeCallbackConsumer,offline补注册raw_segment产物已被并发写入,跳过,clipNo:{}",
                    clipDO.getClipNo());
        }
    }

    /**
     * 读取字段：优先 primary 对象，为空时回退到 fallback 对象（如 clip_info / clip_info.clip）。
     */
    private static String readString(JSONObject inputs, JSONObject nested, String key) {
        String value = inputs.getString(key);
        if (StrUtil.isBlank(value) && nested != null) {
            value = nested.getString(key);
        }
        return value;
    }

    private static Long readLong(JSONObject inputs, JSONObject nested, String key) {
        Long value = inputs.getLong(key);
        if (value == null && nested != null) {
            value = nested.getLong(key);
        }
        return value;
    }

    private static LocalDateTime nanosToLocalDateTime(long nanos) {
        long seconds = nanos / NANOS_PER_SECOND;
        long nanosOfSecond = nanos % NANOS_PER_SECOND;
        return LocalDateTime.ofInstant(
                Instant.ofEpochSecond(seconds, nanosOfSecond),
                ZoneId.systemDefault());
    }

    private void updateClipProcessStatus(String clipNo, ClipProcessStatusEnum status) {
        try {
            ClipDO clipDO = clipService.getByClipNo(clipNo);
            if (clipDO != null) {
                clipDO.setProcessStatus(status.getStatus());
                clipService.updateClipById(clipDO);
                log.info("ClipStandardizeCallbackConsumer,Clip状态更新为{},clipNo:{}, id:{}",
                        status.getStatus(), clipNo, clipDO.getId());
            }
        } catch (Exception e) {
            log.error("ClipStandardizeCallbackConsumer,更新Clip状态失败,clipNo:{}, status:{}, error:{}",
                    clipNo, status.getStatus(), e.getMessage(), e);
        }
    }

}

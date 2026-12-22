package com.deepway.adc.data.management.mq.consumer.strategy;

import cn.hutool.core.util.StrUtil;
import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONArray;
import com.alibaba.fastjson.JSONObject;
import com.deepway.adc.data.management.dal.dataobject.clip.ArtifactDO;
import com.deepway.adc.data.management.dal.dataobject.clip.ClipDO;
import com.deepway.adc.data.management.dal.redis.RedisKeyConstants;
import com.deepway.adc.data.management.enums.clip.ArtifactStatusEnum;
import com.deepway.adc.data.management.enums.clip.ClipArtifactTypeEnum;
import com.deepway.adc.data.management.enums.pipeline.PipelineInstanceStatusEnum;
import com.deepway.adc.data.management.framework.datalake.DataLakeTenantResolver;
import com.deepway.adc.data.management.framework.datalake.config.DataLakeProperties;
import com.deepway.adc.data.management.framework.datalake.config.DataLakeProperties;
import com.deepway.adc.data.management.service.clip.ArtifactService;
import com.deepway.adc.data.management.service.clip.ClipService;
import com.deepway.adc.data.management.service.pipeline.response.PipelineCallBackResponse;
import com.deepway.adc.framework.tenant.core.context.TenantContextHolder;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.rocketmq.client.apis.consumer.ConsumeResult;
import org.apache.rocketmq.client.apis.message.MessageView;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
import org.springframework.stereotype.Component;

import java.nio.ByteBuffer;
import java.util.concurrent.TimeUnit;

/**
 * Clip 产物注册消费策略：仅登记流水线产物（dm_artifact），不改 Clip 状态、不触发后续流水线
 * <p>
 * 消息结构与标准化回调一致（PipelineCallBackResponse）：
 * inputs 用 clip_no / tenant_id；outputs 用 clip_no（兜底）、standardization_version、artifacts
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class ClipArtifactRegisterConsumerStrategy implements DataLakeEventConsumerStrategy {

    private final DataLakeProperties dataLakeProperties;
    private final DataLakeTenantResolver dataLakeTenantResolver;
    private final ClipService clipService;
    private final ArtifactService artifactService;
    private final RedissonClient redissonClient;

    @Override
    public String getTag() {
        return dataLakeProperties.getMqTagClipArtifactRegister();
    }

    @Override
    public ConsumeResult consume(MessageView messageView) {
        try {
            ByteBuffer bodyBuffer = messageView.getBody();
            byte[] bodyBytes = new byte[bodyBuffer.remaining()];
            bodyBuffer.get(bodyBytes);
            PipelineCallBackResponse message = JSON.parseObject(bodyBytes, PipelineCallBackResponse.class);

            log.info("ClipArtifactRegisterConsumer,开始消费,instanceCode:{}, status:{},message:{}",
                    message.getInstanceCode(), message.getStatus(), JSONObject.toJSONString(message));

            JSONObject inputs = message.getInputs();

            if (message.getInputs() == null) {
                log.error("ClipArtifactRegisterConsumer,inputs为空,instanceCode:{}", message.getInstanceCode());
                return ConsumeResult.SUCCESS;
            }

            JSONObject outputs = message.getOutputs();

            // 优先使用input中的租户ID，没有则默认L4租户
            Long tenantId = dataLakeTenantResolver.resolveCallbackTenantId(inputs.getLong("tenant_id"));
            TenantContextHolder.setTenantId(tenantId);

            if (!PipelineInstanceStatusEnum.SUCCEEDED.getStatus().equalsIgnoreCase(message.getStatus())) {
                log.info("ClipArtifactRegisterConsumer,流水线未成功,跳过,instanceCode:{}, status:{},mqMessageId:{}",
                        message.getInstanceCode(), message.getStatus(), messageView.getMessageId());
                return ConsumeResult.SUCCESS;
            }

            if (outputs == null) {
                log.error("ClipArtifactRegisterConsumer,outputs为空,instanceCode:{}", message.getInstanceCode());
                return ConsumeResult.SUCCESS;
            }

            String clipNo = getClipNo(inputs, outputs);
            if (StrUtil.isBlank(clipNo)) {
                log.error("ClipArtifactRegisterConsumer,clip_no为空,instanceCode:{}", message.getInstanceCode());
                return ConsumeResult.SUCCESS;
            }

            ClipDO clipDO = clipService.getByClipNo(clipNo);
            if (clipDO == null) {
                log.error("ClipArtifactRegisterConsumer,未找到Clip记录,clipNo:{}", clipNo);
                return ConsumeResult.FAILURE;
            }

            ArtifactDO rawSegmentArtifact = artifactService.getByClipIdAndType(
                    clipDO.getId(), ClipArtifactTypeEnum.RAW_SEGMENT.getType());

            JSONArray artifacts = outputs.getJSONArray("artifacts");
            if (artifacts == null || artifacts.isEmpty()) {
                log.warn("ClipArtifactRegisterConsumer,outputs.artifacts为空,clipNo:{}", clipNo);
                return ConsumeResult.SUCCESS;
            }
            String standardizationVersion = outputs.getString("standardization_version");

            int insertCount = 0;
            for (int i = 0; i < artifacts.size(); i++) {
                JSONObject artifactJson = artifacts.getJSONObject(i);
                if (processArtifact(artifactJson, clipDO, rawSegmentArtifact, standardizationVersion, message, tenantId)) {
                    insertCount++;
                }
            }

            log.info("ClipArtifactRegisterConsumer,消费完成,clipNo:{}, artifactCount:{}, inserted:{}",
                    clipNo, artifacts.size(), insertCount);

            return ConsumeResult.SUCCESS;
        } catch (Exception e) {
            log.error("ClipArtifactRegisterConsumer,消费失败,messageId:{}, error:{}",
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

    private boolean processArtifact(JSONObject artifactJson, ClipDO clipDO,
                                    ArtifactDO rawSegmentArtifact,
                                    String standardizationVersion, PipelineCallBackResponse message, Long tenantId) {
        String path = artifactJson.getString("path");
        if (StrUtil.isBlank(path)) {
            log.warn("ClipArtifactRegisterConsumer,artifact path为空,跳过");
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
            log.error("ClipArtifactRegisterConsumer,获取锁被中断,lockKey:{}", lockKey, e);
            return false;
        }

        if (!locked) {
            log.warn("ClipArtifactRegisterConsumer,获取锁失败,稍后重试,lockKey:{}", lockKey);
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
            artifactDO.setCreator("clip-artifact-register");
            artifactDO.setUpdater("clip-artifact-register");

            // 在锁内调用事务方法，保证事务提交后才释放锁
            Long artifactId = artifactService.replaceArtifactWithLineage(artifactDO, rawSegmentArtifact);
            log.info("ClipArtifactRegisterConsumer,处理Artifact完成,clipId:{}, type:{}, name:{}, id:{}",
                    clipDO.getId(), type, name, artifactId);
            return true;
        } finally {
            if (lock.isHeldByCurrentThread()) {
                lock.unlock();
            }
        }
    }

}

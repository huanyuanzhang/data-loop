package com.deepway.adc.data.management.mq.consumer.strategy;

import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONObject;
import com.deepway.adc.data.management.framework.datalake.config.DataLakeProperties;
import com.deepway.adc.data.management.service.dataset.sync.DatasetSyncService;
import com.deepway.adc.data.management.service.pipeline.response.PipelineCallBackResponse;
import com.deepway.adc.framework.tenant.core.context.TenantContextHolder;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.rocketmq.client.apis.consumer.ConsumeResult;
import org.apache.rocketmq.client.apis.message.MessageView;
import org.springframework.stereotype.Component;

import java.nio.ByteBuffer;

/**
 * 数据集跨云同步批量终态消费策略（Pipeline → 平台，topic 内 tag：dataset-sync-clip-progress）。
 * 只发批量终态（SUCCEEDED/FAILED/SKIPPED），无逐 Clip RUNNING 进度；
 * 幂等与归属校验在 Service 内完成（task_id + clip_no + attempt，终态不回退）。
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class DatasetSyncProgressConsumerStrategy implements DataLakeEventConsumerStrategy {

    private final DataLakeProperties dataLakeProperties;
    private final DatasetSyncService datasetSyncService;

    @Override
    public String getTag() {
        return dataLakeProperties.getMqTagDatasetSyncProgress();
    }

    @Override
    public ConsumeResult consume(MessageView messageView) {
        byte[] bodyBytes;
        try {
            ByteBuffer bodyBuffer = messageView.getBody();
            bodyBytes = new byte[bodyBuffer.remaining()];
            bodyBuffer.get(bodyBytes);
            PipelineCallBackResponse message = JSON.parseObject(bodyBytes, PipelineCallBackResponse.class);
            JSONObject inputs = message == null ? null : message.getInputs();
            if (inputs == null) {
                log.error("DatasetSyncProgressConsumer,消息缺少inputs,丢弃,mqMessageId:{}", messageView.getMessageId());
                return ConsumeResult.SUCCESS;
            }
            Long tenantId = inputs.getLong("tenant_id");
            if (tenantId != null) {
                TenantContextHolder.setTenantId(tenantId);
            }
            JSONObject outputs = message.getOutputs();
            log.info("DatasetSyncProgressConsumer,开始消费,taskId:{}, attempt:{}, clipNo:{}, status:{}, mqMessageId:{}",
                    inputs.getString("task_id"), inputs.getInteger("attempt"),
                    outputs == null ? null : outputs.getString("clip_no"),
                    outputs == null ? null : outputs.getString("sync_status"),
                    messageView.getMessageId());
            datasetSyncService.consumeBatchTerminal(message);
            return ConsumeResult.SUCCESS;
        } catch (Exception e) {
            // 落库失败整批重试消费（幂等保证不重复生效），超限进死信告警
            log.error("DatasetSyncProgressConsumer,消费异常,等待重投,mqMessageId:{}",
                    messageView.getMessageId(), e);
            return ConsumeResult.FAILURE;
        } finally {
            TenantContextHolder.clear();
        }
    }
}

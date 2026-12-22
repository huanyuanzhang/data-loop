package com.deepway.adc.data.management.mq.consumer.strategy;

import com.alibaba.fastjson.JSON;
import com.deepway.adc.data.management.framework.datalake.config.DataLakeProperties;
import com.deepway.adc.data.management.mq.message.ClipGtCopyMessage;
import com.deepway.adc.data.management.service.clip.ClipService;
import com.deepway.adc.framework.tenant.core.context.TenantContextHolder;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.rocketmq.client.apis.consumer.ConsumeResult;
import org.apache.rocketmq.client.apis.message.MessageView;
import org.springframework.stereotype.Component;

import java.nio.ByteBuffer;

/**
 * Clip 标注验收 GT 拷贝消费策略：按消息 skipCopy 开关决定走「拷贝+登记」或「仅登记 gt 产物」
 * （GT 已按规则放置在 clip 目录下时 skipCopy=true，跳过拷贝）
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class ClipGtCopyConsumerStrategy implements DataLakeEventConsumerStrategy {

    private final DataLakeProperties dataLakeProperties;
    private final ClipService clipService;

    @Override
    public String getTag() {
        return dataLakeProperties.getMqTagClipGtCopy();
    }

    @Override
    public ConsumeResult consume(MessageView messageView) {
        try {
            ByteBuffer bodyBuffer = messageView.getBody();
            byte[] bodyBytes = new byte[bodyBuffer.remaining()];
            bodyBuffer.get(bodyBytes);
            ClipGtCopyMessage message = JSON.parseObject(bodyBytes, ClipGtCopyMessage.class);

            log.info("ClipGtCopyConsumer,开始消费,clipNo:{}, taskType:{}, gtVersion:{}, skipCopy:{}, messageId:{}",
                    message.getClipNo(), message.getTaskType(), message.getGtVersion(),
                    message.getSkipCopy(), messageView.getMessageId());

            TenantContextHolder.setTenantId(message.getTenantId());
            if (Boolean.TRUE.equals(message.getSkipCopy())) {
                // GT 已按规则放置：跳过拷贝，仅登记产物
                clipService.registerGtArtifacts(message.getClipNo(), message.getTaskType(),
                        message.getGtVersion(), message.getGtPath());
            } else {
                clipService.copyGtArtifacts(message.getClipNo(), message.getTaskType(),
                        message.getGtVersion(), message.getGtPath());
            }

            log.info("ClipGtCopyConsumer,消费完成,clipNo:{}, taskType:{}, messageId:{}",
                    message.getClipNo(), message.getTaskType(), messageView.getMessageId());
            return ConsumeResult.SUCCESS;
        } catch (Exception e) {
            log.error("ClipGtCopyConsumer,消费失败等待重投,messageId:{}, error:{}",
                    messageView.getMessageId(), e.getMessage(), e);
            return ConsumeResult.FAILURE;
        } finally {
            TenantContextHolder.clear();
        }
    }

}

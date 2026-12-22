package com.deepway.adc.data.collection.mq.consumer;

import com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants;
import com.deepway.adc.framework.common.exception.ServiceException;
import com.deepway.adc.data.collection.framework.datalake.config.DataLakeProperties;
import com.deepway.adc.data.collection.service.tagging.TagClipService;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.apache.rocketmq.client.annotation.RocketMQMessageListener;
import org.apache.rocketmq.client.apis.consumer.ConsumeResult;
import org.apache.rocketmq.client.apis.message.MessageView;
import org.apache.rocketmq.client.core.RocketMQListener;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;

/**
 * CLIP 标准化回调消费者
 */
@Component
@Slf4j
@RocketMQMessageListener(
        topic = "${adc.data-lake.mq-topic}",
        tag = "${adc.data-lake.mq-clip-tag:clip-standardize-callback}",
        consumerGroup = "${adc.data-lake.mq-consumer-group}")
public class ClipStandardizeCallbackConsumer implements RocketMQListener {

    @Resource
    private TagClipService tagClipService;
    @Resource
    private DataLakeProperties dataLakeProperties;

    @Override
    public ConsumeResult consume(MessageView messageView) {
        String msgId = messageView.getMessageId() == null ? "" : messageView.getMessageId().toString();
        String tag = messageView.getTag().orElse("");
        // 消息体按 UTF-8 解码为 JSON 全文，原样交给 Service 解析与落台账。
        String body = StandardCharsets.UTF_8.decode(messageView.getBody()).toString();
        log.info("[consume] 收到 CLIP 标准化回调，msgId={}, topic={}, tag={}, deliveryAttempt={}, bodyLength={}", msgId, messageView.getTopic(), tag, messageView.getDeliveryAttempt(), body.length());
        try {
            tagClipService.handleClipCallback(body,msgId);
            log.info("[consume] CLIP 回调处理成功，msgId={}", msgId);
            return ConsumeResult.SUCCESS;
        } catch (RuntimeException e) {
            return retryOrFail(messageView, msgId, body, e);
        }
    }

    /**
     * 瞬时失败决策：投递次数超过 max-retry → 回 SUCCESS 终止重投（台账已在 Service 内标 FAILED）；
     * 否则回 FAILURE 触发 MQ 重投，重跑走「先删后写」保证幂等。
     */
    private ConsumeResult retryOrFail(MessageView messageView, String msgId, String body, RuntimeException e) {
        if (e instanceof ServiceException serviceException && (TagErrorCodeConstants.TAG_CLIP_MATCH_BUSY.getCode().equals(serviceException.getCode()) || TagErrorCodeConstants.TAG_CLIP_MATCH_INTERRUPTED.getCode().equals(serviceException.getCode()) || TagErrorCodeConstants.TAG_CLIP_MATCH_LOCK_UNAVAILABLE.getCode().equals(serviceException.getCode()))) {
            // 此时可能尚未落台账，不允许按业务重试上限确认丢弃；交给 Broker 重投或进入死信。
            log.warn("[consume] CLIP 尚未取得匹配锁，保留消息重投，msgId={}", msgId, e);
            return ConsumeResult.FAILURE;
        }
        int attempt = messageView.getDeliveryAttempt();
        int maxRetry = dataLakeProperties.getMqClipTagMaxRetry();
        if (attempt > maxRetry) {
            log.error("[consume] CLIP 回调重试耗尽({}/{})，终止重投，msgId={}, body={}", attempt, maxRetry, msgId, body, e);
            return ConsumeResult.SUCCESS;
        }
        log.warn("[consume] CLIP 回调处理失败(第{}次投递)，返回 FAILURE 重投，msgId={}", attempt, msgId, e);
        return ConsumeResult.FAILURE;
    }
}

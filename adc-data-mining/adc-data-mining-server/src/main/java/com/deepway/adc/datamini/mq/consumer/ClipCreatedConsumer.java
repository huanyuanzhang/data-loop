package com.deepway.adc.datamini.mq.consumer;

import com.deepway.adc.datamini.controller.vo.tagger.TaggerErrorCodes;
import com.deepway.adc.datamini.config.TaggerProperties;
import com.deepway.adc.datamini.mq.message.ClipCreatedMessage;
import com.deepway.adc.datamini.service.tagger.RealtimeGapService;
import com.deepway.adc.datamini.service.tagger.TaggerPendingEventService;
import com.deepway.adc.framework.common.exception.ServiceException;
import com.deepway.adc.datamini.framework.util.JsonUtils;
import lombok.extern.slf4j.Slf4j;
import org.apache.rocketmq.client.annotation.RocketMQMessageListener;
import org.apache.rocketmq.client.apis.consumer.ConsumeResult;
import org.apache.rocketmq.client.apis.message.MessageView;
import org.apache.rocketmq.client.core.RocketMQListener;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;

/**
 * ClipCreated 事件消费者（设计文档 §5.3 事件驱动入口，模块 F）
 * <p>
 * 并发消费（缺口写入 / 认领 / 触发全程幂等，不依赖顺序）。
 * 消费开关 {@code dataclip.tagger-management.mq.clip-created-enabled}（topic 未创建 / 本地无 MQ 时置 false）。
 */
@Slf4j
@Component
@ConditionalOnProperty(name = "dataclip.tagger-management.mq.clip-created-enabled",
        havingValue = "true", matchIfMissing = true)
@RocketMQMessageListener(
        topic = "${dataclip.tagger-management.mq.clip-created-topic}",
        tag = "${dataclip.tagger-management.mq.clip-created-tag}",
        consumerGroup = "${dataclip.tagger-management.mq.clip-created-consumer-group}",
        consumptionThreadCount = 4,
        requestTimeout = 10)
public class ClipCreatedConsumer implements RocketMQListener {

    /** clip 落库晚于事件到达（上游竞态）时的最大容忍投递次数 */
    private static final int MAX_DELIVERY_ATTEMPT = 3;

    private final RealtimeGapService realtimeGapService;
    private final TaggerPendingEventService pendingEventService;
    private final TaggerProperties taggerProperties;

    public ClipCreatedConsumer(RealtimeGapService realtimeGapService, TaggerPendingEventService pendingEventService,
                               TaggerProperties taggerProperties) {
        this.realtimeGapService = realtimeGapService;
        this.pendingEventService = pendingEventService;
        this.taggerProperties = taggerProperties;
    }

    @Override
    public ConsumeResult consume(MessageView view) {
        TaggerProperties.Mq mq = taggerProperties.getMq();
        String json = StandardCharsets.UTF_8.decode(view.getBody()).toString();
        ClipCreatedMessage msg;
        try {
            msg = JsonUtils.getMapper().readValue(json, ClipCreatedMessage.class);
        } catch (Exception e) {
            log.error("[tagger][clip-created] 消息反序列化失败，交由 MQ 死信处理 msgId={}", view.getMessageId(), e);
            return ConsumeResult.FAILURE;
        }
        if (msg == null || msg.getClipNo() == null || msg.getClipNo().isBlank()) {
            log.error("[tagger][clip-created] 消息缺少 outputs.clip_no，交由 MQ 死信处理 msgId={}", view.getMessageId());
            return ConsumeResult.FAILURE;
        }
        try {
            realtimeGapService.onClipCreated(msg.getClipNo());
            return ConsumeResult.SUCCESS;
        } catch (ServiceException e) {
            if (e.getCode() == TaggerErrorCodes.CLIP_NOT_FOUND) {
                if (view.getDeliveryAttempt() <= MAX_DELIVERY_ATTEMPT) {
                    return ConsumeResult.FAILURE;
                }
                pendingEventService.saveClipCreated(mq.getClipCreatedTopic(), mq.getClipCreatedTag(),
                        mq.getClipCreatedConsumerGroup(), view.getMessageId().toString(), json, msg);
                return ConsumeResult.SUCCESS;
            }
            log.error("[tagger][clip-created] 业务处理失败 code={} clipNo={}", e.getCode(), msg.getClipNo(), e);
            return ConsumeResult.FAILURE;
        } catch (RuntimeException e) {
            log.error("[tagger][clip-created] 消费异常重投(第{}次投递) clipNo={}", view.getDeliveryAttempt(),
                    msg.getClipNo(), e);
            return ConsumeResult.FAILURE;
        }
    }
}

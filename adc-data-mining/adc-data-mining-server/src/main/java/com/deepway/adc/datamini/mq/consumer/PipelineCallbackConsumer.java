package com.deepway.adc.datamini.mq.consumer;

import com.deepway.adc.datamini.config.TaggerProperties;
import com.deepway.adc.datamini.framework.util.JsonUtils;
import com.deepway.adc.datamini.mq.message.PipelineCallbackMessage;
import com.deepway.adc.datamini.service.tagger.PipelineCallbackService;
import com.deepway.adc.datamini.service.tagger.TaggerCallbackRecordService;
import com.deepway.adc.datamini.service.tagger.TaggerPendingEventService;
import lombok.extern.slf4j.Slf4j;
import org.apache.rocketmq.client.annotation.RocketMQMessageListener;
import org.apache.rocketmq.client.apis.consumer.ConsumeResult;
import org.apache.rocketmq.client.apis.message.MessageView;
import org.apache.rocketmq.client.core.RocketMQListener;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;

/**
 * 平台打标结果回调消费者（设计文档 §8.2，模块 F）
 * <p>
 * 并发消费（入账以幂等键 + FOR UPDATE 收敛锁保证正确性，不依赖顺序）。
 * 消费开关 {@code dataclip.tagger-management.mq.callback-enabled}。
 */
@Slf4j
@Component
@ConditionalOnProperty(name = "dataclip.tagger-management.mq.callback-enabled",
        havingValue = "true", matchIfMissing = true)
@RocketMQMessageListener(
        topic = "${dataclip.tagger-management.mq.callback-topic}",
        tag = "${dataclip.tagger-management.mq.callback-tag}",
        consumerGroup = "${dataclip.tagger-management.mq.callback-consumer-group}",
        consumptionThreadCount = 4,
        requestTimeout = 10)
public class PipelineCallbackConsumer implements RocketMQListener {

    /** MQ 的短时重试阈值；耗尽后改为持久化隔离而非静默丢弃。 */
    private static final int MAX_DELIVERY_ATTEMPT = 5;

    private final PipelineCallbackService pipelineCallbackService;
    private final TaggerCallbackRecordService callbackRecordService;
    private final TaggerPendingEventService pendingEventService;
    private final TaggerProperties taggerProperties;

    public PipelineCallbackConsumer(PipelineCallbackService pipelineCallbackService,
                                    TaggerCallbackRecordService callbackRecordService,
                                    TaggerPendingEventService pendingEventService,
                                    TaggerProperties taggerProperties) {
        this.pipelineCallbackService = pipelineCallbackService;
        this.callbackRecordService = callbackRecordService;
        this.pendingEventService = pendingEventService;
        this.taggerProperties = taggerProperties;
    }

    @Override
    public ConsumeResult consume(MessageView view) {
        TaggerProperties.Mq mq = taggerProperties.getMq();
        String json = StandardCharsets.UTF_8.decode(view.getBody()).toString();
        PipelineCallbackMessage msg;
        try {
            msg = JsonUtils.getMapper().readValue(json, PipelineCallbackMessage.class);
        } catch (Exception e) {
            log.error("[tagger][callback] 消息反序列化失败，交由 MQ 死信处理 msgId={}", view.getMessageId(), e);
            return ConsumeResult.FAILURE;
        }
        if (msg == null || msg.getPipelineRunId() == null || msg.getClipNo() == null) {
            log.error("[tagger][callback] 消息缺少必要字段(instance_code/clip_no)，交由 MQ 死信处理 msgId={}",
                    view.getMessageId());
            return ConsumeResult.FAILURE;
        }
        // 到达即记（独立事务）：无论后续走正常入账、隔离还是重投，到达事实先落库；
        // 记录失败不阻断消费主链路（可观测性让位于可用性）
        try {
            callbackRecordService.record(msg);
        } catch (RuntimeException e) {
            log.error("[tagger][callback] 到达记录写入失败（不阻断入账） runId={} clipNo={}",
                    msg.getPipelineRunId(), msg.getClipNo(), e);
        }
        try {
            if (!pipelineCallbackService.handleCallback(msg)) {
                pendingEventService.saveCallback(mq.getCallbackTopic(), mq.getCallbackTag(),
                        mq.getCallbackConsumerGroup(), view.getMessageId().toString(), json, msg);
            }
            return ConsumeResult.SUCCESS;
        } catch (RuntimeException e) {
            int attempt = view.getDeliveryAttempt();
            if (attempt > MAX_DELIVERY_ATTEMPT) {
                pendingEventService.saveCallback(mq.getCallbackTopic(), mq.getCallbackTag(),
                        mq.getCallbackConsumerGroup(), view.getMessageId().toString(), json, msg);
                log.error("[tagger][callback] 入账重试耗尽，已持久化待重处理 runId={} clipNo={}",
                        msg.getPipelineRunId(), msg.getClipNo(), e);
                return ConsumeResult.SUCCESS;
            }
            log.warn("[tagger][callback] 入账失败(第{}次投递)重投 runId={} clipNo={}", attempt,
                    msg.getPipelineRunId(), msg.getClipNo(), e);
            return ConsumeResult.FAILURE;
        }
    }
}

package com.deepway.adc.data.collection.mq.consumer;

import com.alibaba.fastjson.JSONObject;
import com.deepway.adc.data.collection.service.trigger.TriggerKafkaUpstreamService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;

@Component
@RequiredArgsConstructor
@Slf4j
public class TriggerKafkaUpstreamConsumer {

    private final TriggerKafkaUpstreamService triggerKafkaUpstreamService;

    @KafkaListener(
            topics = "#{@triggerKafkaProperties.upstreamTopics()}",
            groupId = "#{@triggerKafkaProperties.mqConsumerGroupUpstream}"
    )
    public void consume(String payload) {
        try {
            log.info("TriggerKafkaUpstreamConsumer.consume,收到 Trigger 上行消息,payload:{}", JSONObject.toJSONString(payload));
            triggerKafkaUpstreamService.consume(payload);
        } catch (Exception e) {
            log.error("TriggerKafkaUpstreamConsumer.consume,消费 Trigger 上行消息失败,payload:{},Exception:{}", JSONObject.toJSONString(payload), e.getMessage(), e);
        }
    }

}

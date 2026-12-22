package com.deepway.adc.data.collection.framework.kafka.core;

import com.alibaba.fastjson.JSONObject;
import com.deepway.adc.data.collection.framework.trigger.config.TriggerKafkaProperties;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.util.Map;

@Component
@RequiredArgsConstructor
@Slf4j
public class TriggerKafkaDownlinkPublisher {

    private final DataCollectionKafkaProducer kafkaProducer;
    private final TriggerKafkaProperties triggerKafkaProperties;

    public void publish(String deviceName, String messageType, Map<String, Object> payload) {
        if (Boolean.FALSE.equals(triggerKafkaProperties.getMqProducerEnabled())) {
            log.info("Trigger Kafka downlink producer disabled, skip publish, key={}, messageType={}, payload={}", deviceName, messageType, JSONObject.toJSONString(payload));
            return;
        }
        String topic = resolveTopic(messageType);
        kafkaProducer.send(topic, deviceName, payload).join();
        log.info("Trigger Kafka downlink publish success, topic={}, key={}, messageType={}, payload={}", topic, deviceName, messageType, JSONObject.toJSONString(payload));
    }

    private String resolveTopic(String messageType) {
        if (messageType != null && messageType.startsWith("config/")) {
            return requireTopic(triggerKafkaProperties.getMqTopicConfigDownlink(), messageType);
        }
        if (messageType != null && messageType.startsWith("event/")) {
            return requireTopic(triggerKafkaProperties.getMqTopicEventDownlink(), messageType);
        }
        if (messageType != null && (messageType.startsWith("upload/") || messageType.startsWith("token/"))) {
            return requireTopic(triggerKafkaProperties.getMqTopicUploadDownlink(), messageType);
        }
        throw new IllegalArgumentException("未知 Trigger 下行消息类型: " + messageType);
    }

    private String requireTopic(String topic, String messageType) {
        if (!StringUtils.hasText(topic)) {
            throw new IllegalStateException("Trigger 下行 Topic 未配置,messageType=" + messageType);
        }
        return topic;
    }

}

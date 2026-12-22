package com.deepway.adc.data.collection.framework.kafka.core;

import com.deepway.adc.data.collection.framework.kafka.config.KafkaTopicProperties;
import lombok.RequiredArgsConstructor;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.util.concurrent.CompletableFuture;

/**
 * 数据采集 Kafka 生产者。
 */
@Component
@RequiredArgsConstructor
public class DataCollectionKafkaProducer {

    private final KafkaTemplate<Object, Object> kafkaTemplate;
    private final KafkaTopicProperties topicProperties;

    public CompletableFuture<?> send(String topic, Object payload) {
        return kafkaTemplate.send(topic, payload).thenApply(result -> result);
    }

    public CompletableFuture<?> send(String topic, String key, Object payload) {
        return kafkaTemplate.send(topic, key, payload).thenApply(result -> result);
    }

    public CompletableFuture<?> sendByCode(String topicCode, Object payload) {
        return send(resolveTopic(topicCode), payload);
    }

    public CompletableFuture<?> sendByCode(String topicCode, String key, Object payload) {
        return send(resolveTopic(topicCode), key, payload);
    }

    private String resolveTopic(String topicCode) {
        String topic = topicProperties.getTopics().get(topicCode);
        if (!StringUtils.hasText(topic)) {
            throw new IllegalArgumentException("Kafka topic 未配置: adc.kafka.topics." + topicCode);
        }
        return topic;
    }

}

package com.deepway.adc.data.collection.framework.kafka.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.cloud.context.config.annotation.RefreshScope;
import org.springframework.stereotype.Component;

import java.util.HashMap;
import java.util.Map;

/**
 * 数据采集 Kafka 主题配置。
 */
@Component
@RefreshScope
@ConfigurationProperties(prefix = "adc.kafka")
@Data
public class KafkaTopicProperties {

    /**
     * 业务主题映射，例如 adc.kafka.topics.raw-data-created。
     */
    private Map<String, String> topics = new HashMap<>();

}

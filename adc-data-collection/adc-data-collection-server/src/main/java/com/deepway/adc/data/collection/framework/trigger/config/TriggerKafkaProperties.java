package com.deepway.adc.data.collection.framework.trigger.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.util.ArrayList;
import java.util.List;

/**
 * Trigger Kafka 配置。
 */
@Component
@ConfigurationProperties(prefix = "adc.trigger-kafka")
@Data
public class TriggerKafkaProperties {

    /**
     * 配置下行 Topic。
     */
    private String mqTopicConfigDownlink;

    /**
     * 事件 ACK 下行 Topic。
     */
    private String mqTopicEventDownlink;

    /**
     * 上传授权/Token 刷新下行 Topic。
     */
    private String mqTopicUploadDownlink;

    /**
     * 配置上行 Topic。
     */
    private String mqTopicConfigUpstream;

    /**
     * 事件上行 Topic。
     */
    private String mqTopicEventUpstream;

    /**
     * 上传状态上行 Topic。
     */
    private String mqTopicUploadUpstream;

    /**
     * 心跳上行 Topic。
     */
    private String mqTopicHeartbeatUpstream;

    /**
     * Trigger 上行消费组。
     */
    private String mqConsumerGroupUpstream;

    /**
     * 是否启用 Trigger Kafka 下行生产。
     */
    private Boolean mqProducerEnabled = true;

    public String[] upstreamTopics() {
        List<String> topics = new ArrayList<>();
        addTopic(topics, mqTopicConfigUpstream);
        addTopic(topics, mqTopicEventUpstream);
        addTopic(topics, mqTopicUploadUpstream);
        addTopic(topics, mqTopicHeartbeatUpstream);
        return topics.toArray(String[]::new);
    }

    private void addTopic(List<String> topics, String topic) {
        if (StringUtils.hasText(topic)) {
            topics.add(topic);
        }
    }

}

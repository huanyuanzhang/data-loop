package com.deepway.adc.data.management.service.datajob.infrastructure;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang3.StringUtils;
import org.apache.rocketmq.client.core.RocketMQClientTemplate;
import org.apache.rocketmq.client.support.RocketMQHeaders;
import org.springframework.messaging.Message;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.stereotype.Component;

import jakarta.annotation.Resource;
import java.time.Duration;

/**
 * RocketMQ 消息发送器
 */
@Component
@Slf4j
public class RocketMqSender {

    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper();

    @Resource
    private RocketMQClientTemplate rocketMQTemplate;

    public boolean syncSendWithKey(String topic, Object message, String key, String logTag) {
        MessageBuilder<Object> builder = MessageBuilder.withPayload(message);
        if (StringUtils.isNotEmpty(key)) {
            builder.setHeader(RocketMQHeaders.KEYS, key);
        }
        Message<Object> buildMessage = builder.build();
        try {
            rocketMQTemplate.send(topic, buildMessage);
            log.info("{}-send success, topic:{}", logTag, topic);
            return true;
        } catch (Exception e) {
            log.error("{}-send error, topic:{}, message:{}", logTag, topic, toJson(message), e);
            return false;
        }
    }

    public boolean syncDelaySendWithKey(String topic, Object message, String key, RocketMQDelayLevel delayLevel, String logTag) {
        MessageBuilder<Object> builder = MessageBuilder.withPayload(message);
        if (StringUtils.isNotEmpty(key)) {
            builder.setHeader(RocketMQHeaders.KEYS, key);
        }
        Message<Object> buildMessage = builder.build();
        try {
            rocketMQTemplate.syncSendDelayMessage(topic, buildMessage, Duration.ofSeconds(delayLevel.getSeconds()));
            log.info("{}-delay send success, topic:{}, delaySec:{}",
                    logTag, topic, delayLevel.getSeconds());
            return true;
        } catch (Exception e) {
            log.error("{}-delay send error, topic:{}, message:{}", logTag, topic, toJson(message), e);
            return false;
        }
    }

    private String toJson(Object obj) {
        try { return OBJECT_MAPPER.writeValueAsString(obj); }
        catch (JsonProcessingException e) { return obj.toString(); }
    }

    public enum RocketMQDelayLevel {
        SEC_1(1, 1), SEC_5(2, 5), SEC_10(3, 10), SEC_30(4, 30),
        MIN_1(5, 60), MIN_2(6, 120), MIN_3(7, 180), MIN_4(8, 240), MIN_5(9, 300),
        MIN_6(10, 360), MIN_7(11, 420), MIN_8(12, 480), MIN_9(13, 540), MIN_10(14, 600),
        MIN_20(15, 1200), MIN_30(16, 1800), HOUR_1(17, 3600), HOUR_2(18, 7200);

        private final int level;
        private final int seconds;

        RocketMQDelayLevel(int level, int seconds) { this.level = level; this.seconds = seconds; }
        public int getLevel() { return level; }
        public int getSeconds() { return seconds; }

        public static RocketMQDelayLevel ofSeconds(int seconds) {
            for (RocketMQDelayLevel dl : values()) {
                if (dl.seconds >= seconds) return dl;
            }
            return HOUR_2;
        }
    }
}

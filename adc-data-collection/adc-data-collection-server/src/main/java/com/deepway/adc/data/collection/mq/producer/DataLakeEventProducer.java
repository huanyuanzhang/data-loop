package com.deepway.adc.data.collection.mq.producer;

import com.deepway.adc.data.collection.framework.datalake.config.DataLakeProperties;
import com.deepway.adc.data.collection.mq.message.TriggerUploadCompletedMessage;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.rocketmq.client.core.RocketMQClientTemplate;
import org.apache.rocketmq.client.support.RocketMQHeaders;
import org.springframework.messaging.Message;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.stereotype.Component;

/**
 * 数据入湖 MQ 生产者。
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class DataLakeEventProducer {

    private final RocketMQClientTemplate rocketMQTemplate;
    private final DataLakeProperties dataLakeProperties;

    /**
     * 发送 Trigger 上传完成消息
     *
     * @param message 上传完成消息
     */
    public void sendTriggerUploadCompleted(TriggerUploadCompletedMessage message) {
        String destination = dataLakeProperties.getMqTopic() + ":" + dataLakeProperties.getMqTagTriggerUploadCompleted();
        Message<TriggerUploadCompletedMessage> mqMsg = MessageBuilder
                .withPayload(message)
                .setHeader(RocketMQHeaders.KEYS, message.getTaskId())
                .build();
        rocketMQTemplate.send(destination, mqMsg);
        log.info("[sendTriggerUploadCompleted][destination={} message={}] 已发送", destination, message);
    }

}

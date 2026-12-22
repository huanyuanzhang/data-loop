package com.deepway.adc.data.management.mq.producer;

import com.deepway.adc.data.management.controller.admin.bos.vo.BosEventVO;
import com.deepway.adc.data.management.framework.datalake.config.DataLakeProperties;
import com.deepway.adc.data.management.mq.message.ClipGtCopyMessage;
import com.deepway.adc.data.management.mq.message.RawDataCreateMessage;
import com.deepway.adc.data.management.mq.message.RawDataCreatedMessage;
import com.deepway.adc.data.management.mq.message.SliceDataCreateMessage;
import com.deepway.adc.data.management.mq.message.SliceDataCreatedMessage;
import com.deepway.adc.data.management.mq.message.VizDataCreatedMessage;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.rocketmq.client.core.RocketMQClientTemplate;
import org.apache.rocketmq.client.support.RocketMQHeaders;
import org.springframework.messaging.Message;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.stereotype.Component;

/**
 * 数据入湖 MQ 生产者
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class DataLakeEventProducer {

    private final RocketMQClientTemplate rocketMQTemplate;
    private final DataLakeProperties dataLakeProperties;

    public void sendSliceDataCreate(BosEventVO event) {
        SliceDataCreateMessage message = SliceDataCreateMessage.of(event);
        String destination = dataLakeProperties.getMqTopic() + ":" + dataLakeProperties.getMqTagSliceDataCreate();
        String bizKey = String.valueOf(event.getContent().getObject());
        Message<SliceDataCreateMessage> mqMsg = MessageBuilder
                .withPayload(message)
                .setHeader(RocketMQHeaders.KEYS, bizKey)
                .build();
        rocketMQTemplate.send(destination, mqMsg);
    }

    public void sendSliceDataCreated(SliceDataCreatedMessage message) {
        String destination = dataLakeProperties.getMqTopic() + ":" + dataLakeProperties.getMqTagSliceDataCreated();
        Message<SliceDataCreatedMessage> mqMsg = MessageBuilder
                .withPayload(message)
                .setHeader(RocketMQHeaders.KEYS, message.getSliceDataNo())
                .build();
        rocketMQTemplate.send(destination, mqMsg);
        log.info("[sendSliceDataCreated][sliceDataNo={}, filePath={}] 已发送",
                message.getSliceDataNo(), message.getFilePath());
    }

    public void sendRawDataCreate(RawDataCreateMessage message) {
        String destination = dataLakeProperties.getMqTopic() + ":" + dataLakeProperties.getMqTagRawDataCreate();
        String bizKey = String.valueOf(message.getEvent().getContent().getObject());
        Message<RawDataCreateMessage> mqMsg = MessageBuilder
                .withPayload(message)
                .setHeader(RocketMQHeaders.KEYS, bizKey)
                .build();
        rocketMQTemplate.send(destination, mqMsg);
    }

    public void sendRawDataCreated(RawDataCreatedMessage message) {
        String destination = dataLakeProperties.getMqTopic() + ":" + dataLakeProperties.getMqTagRawDataCreated();
        Message<RawDataCreatedMessage> mqMsg = MessageBuilder
                .withPayload(message)
                .setHeader(RocketMQHeaders.KEYS, message.getRawDataNo())
                .build();
        rocketMQTemplate.send(destination, mqMsg);
        log.info("[sendRawDataCreated][rawDataNo={}, storagePath={}] 已发送",
                message.getRawDataNo(), message.getStoragePath());
    }

    public void sendVizDataCreated(VizDataCreatedMessage message) {
        String destination = dataLakeProperties.getMqTopic() + ":" + dataLakeProperties.getMqTagVizDataCreated();
        Message<VizDataCreatedMessage> mqMsg = MessageBuilder
                .withPayload(message)
                .setHeader(RocketMQHeaders.KEYS, message.getVizNo())
                .build();
        rocketMQTemplate.send(destination, mqMsg);
        log.info("[sendVizDataCreated][vizNo={}, sourceId={}, type={}] 已发送",
                message.getVizNo(), message.getSourceId(), message.getType());
    }

    public void sendClipGtCopy(ClipGtCopyMessage message) {
        String destination = dataLakeProperties.getMqTopic() + ":" + dataLakeProperties.getMqTagClipGtCopy();
        Message<ClipGtCopyMessage> mqMsg = MessageBuilder
                .withPayload(message)
                .setHeader(RocketMQHeaders.KEYS, message.getClipNo())
                .build();
        rocketMQTemplate.send(destination, mqMsg);
        log.info("[sendClipGtCopy][clipNo={}, taskType={}, gtVersion={},gtPath={}] 已发送",
                message.getClipNo(), message.getTaskType(), message.getGtVersion(),message.getGtPath());
    }

}

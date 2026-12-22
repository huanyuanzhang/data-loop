package com.deepway.adc.data.management.mq.consumer.strategy;

import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONObject;
import com.deepway.adc.data.management.framework.datalake.config.DataLakeProperties;
import com.deepway.adc.data.management.mq.message.SliceDataCreateMessage;
import com.deepway.adc.data.management.service.slice.SliceDataIngestService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.rocketmq.client.apis.consumer.ConsumeResult;
import org.apache.rocketmq.client.apis.message.MessageView;
import org.springframework.stereotype.Component;

import java.nio.ByteBuffer;

/**
 * 切片数据创建消费策略
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class SliceDataCreateConsumerStrategy implements DataLakeEventConsumerStrategy {

    private final SliceDataIngestService sliceDataIngestService;
    private final DataLakeProperties dataLakeProperties;

    @Override
    public String getTag() {
        return dataLakeProperties.getMqTagSliceDataCreate();
    }

    @Override
    public ConsumeResult consume(MessageView messageView) {
        try {
            ByteBuffer bodyBuffer = messageView.getBody();
            byte[] bodyBytes = new byte[bodyBuffer.remaining()];
            bodyBuffer.get(bodyBytes);
            SliceDataCreateMessage message = JSON.parseObject(bodyBytes, SliceDataCreateMessage.class);

            log.info("SliceDataCreateConsumer,开始消费,event:{} ", JSONObject.toJSONString(message.getEvent()));
            sliceDataIngestService.ingest(message.getEvent());
            log.info("SliceDataCreateConsumer,消费完成,event:{} ", JSONObject.toJSONString(message.getEvent()));

            return ConsumeResult.SUCCESS;
        } catch (Exception e) {
            log.error("SliceDataCreateConsumer,消费失败,messageId:{},Exception:{} ", messageView.getMessageId(), e.getMessage(), e);
            return ConsumeResult.FAILURE;
        }
    }

}

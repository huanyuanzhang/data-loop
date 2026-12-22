package com.deepway.adc.data.management.mq.consumer.strategy;

import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.JSONObject;
import com.deepway.adc.data.management.framework.datalake.config.DataLakeProperties;
import com.deepway.adc.data.management.mq.message.RawDataCreateMessage;
import com.deepway.adc.data.management.service.rawdata.RawDataIngestService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.rocketmq.client.apis.consumer.ConsumeResult;
import org.apache.rocketmq.client.apis.message.MessageView;
import org.springframework.stereotype.Component;

import java.nio.ByteBuffer;

/**
 * 原始数据创建消费策略
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class RawDataCreateConsumerStrategy implements DataLakeEventConsumerStrategy {

    private final RawDataIngestService rawDataIngestService;
    private final DataLakeProperties dataLakeProperties;

    @Override
    public String getTag() {
        return dataLakeProperties.getMqTagRawDataCreate();
    }

    @Override
    public ConsumeResult consume(MessageView messageView) {
        try {
            ByteBuffer bodyBuffer = messageView.getBody();
            byte[] bodyBytes = new byte[bodyBuffer.remaining()];
            bodyBuffer.get(bodyBytes);
            RawDataCreateMessage message = JSON.parseObject(bodyBytes, RawDataCreateMessage.class);

            log.info("RawDataCreateConsumer,开始消费,event:{}, dataSource:{} ", JSONObject.toJSONString(message.getEvent()), message.getDataSource());
            rawDataIngestService.ingest(message.getEvent(), message.getDataSource());
            log.info("RawDataCreateConsumer,消费完成,event:{}, dataSource:{} ", JSONObject.toJSONString(message.getEvent()), message.getDataSource());

            return ConsumeResult.SUCCESS;
        } catch (Exception e) {
            log.error("RawDataCreateConsumer,消费失败,messageId:{},Exception:{} ", messageView.getMessageId(), e.getMessage(), e);
            return ConsumeResult.FAILURE;
        }
    }

}

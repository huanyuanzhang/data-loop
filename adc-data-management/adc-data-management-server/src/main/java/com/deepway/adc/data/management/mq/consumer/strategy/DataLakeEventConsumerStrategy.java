package com.deepway.adc.data.management.mq.consumer.strategy;

import org.apache.rocketmq.client.apis.consumer.ConsumeResult;
import org.apache.rocketmq.client.apis.message.MessageView;

/**
 * 数据入湖事件消费策略接口
 */
public interface DataLakeEventConsumerStrategy {

    /**
     * 获取支持的Tag
     *
     * @return Tag
     */
    String getTag();

    /**
     * 消费消息
     *
     * @param messageView 消息
     * @return 消费结果
     */
    ConsumeResult consume(MessageView messageView);

}

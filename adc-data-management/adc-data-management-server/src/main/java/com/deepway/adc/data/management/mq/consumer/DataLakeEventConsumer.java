package com.deepway.adc.data.management.mq.consumer;

import com.deepway.adc.data.management.mq.consumer.strategy.DataLakeEventConsumerStrategy;
import com.deepway.adc.data.management.mq.consumer.strategy.DataLakeEventConsumerStrategyFactory;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.rocketmq.client.annotation.RocketMQMessageListener;
import org.apache.rocketmq.client.apis.consumer.ConsumeResult;
import org.apache.rocketmq.client.apis.message.MessageView;
import org.apache.rocketmq.client.core.RocketMQListener;
import org.springframework.stereotype.Component;

/**
 * 数据入湖事件统一消费者
 */
@Component
@RequiredArgsConstructor
@Slf4j
@RocketMQMessageListener(
        topic = "${adc.data-lake.mq-topic}",
        consumerGroup = "${adc.data-lake.mq-consumer-group}"
)
public class DataLakeEventConsumer implements RocketMQListener {

    private final DataLakeEventConsumerStrategyFactory strategyFactory;

    @Override
    public ConsumeResult consume(MessageView messageView) {
        String tag = messageView.getTag().orElse(null);
        if (tag == null) {
            log.warn("DataLakeEventConsumer,消息tag为空,messageId:{}", messageView.getMessageId());
            return ConsumeResult.SUCCESS;
        }
        DataLakeEventConsumerStrategy strategy = strategyFactory.getStrategy(tag);
        if (strategy == null) {
            log.warn("DataLakeEventConsumer,未找到对应的消费策略,tag:{},messageId:{}", tag, messageView.getMessageId());
            return ConsumeResult.SUCCESS;
        }
        return strategy.consume(messageView);
    }

}

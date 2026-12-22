package com.deepway.adc.data.management.mq.consumer.strategy;

import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * 数据入湖事件消费策略工厂
 */
@Component
public class DataLakeEventConsumerStrategyFactory {

    private final Map<String, DataLakeEventConsumerStrategy> strategyMap;

    public DataLakeEventConsumerStrategyFactory(List<DataLakeEventConsumerStrategy> strategies) {
        this.strategyMap = strategies.stream()
                .collect(Collectors.toMap(DataLakeEventConsumerStrategy::getTag, Function.identity()));
    }

    /**
     * 根据Tag获取消费策略
     *
     * @param tag Tag
     * @return 消费策略，找不到返回null
     */
    public DataLakeEventConsumerStrategy getStrategy(String tag) {
        return strategyMap.get(tag);
    }

}

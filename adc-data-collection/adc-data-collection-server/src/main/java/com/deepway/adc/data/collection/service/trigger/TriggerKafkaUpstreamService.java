package com.deepway.adc.data.collection.service.trigger;

import com.deepway.adc.data.collection.mq.message.trigger.TriggerKafkaUpstreamMessage;

public interface TriggerKafkaUpstreamService {

    TriggerKafkaUpstreamMessage parse(Object payload);

    void consume(Object payload);

}

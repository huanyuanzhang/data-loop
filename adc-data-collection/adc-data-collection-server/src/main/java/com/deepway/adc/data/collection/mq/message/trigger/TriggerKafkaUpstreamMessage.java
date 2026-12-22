package com.deepway.adc.data.collection.mq.message.trigger;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import lombok.Data;

/**
 * 车云上行 Kafka 统一消息信封。
 */
@Data
@JsonIgnoreProperties(ignoreUnknown = true)
public class TriggerKafkaUpstreamMessage {

    private Long id;

    private String vin;

    private Integer serviceID;

    private Integer serviceId;

    private JsonNode jsonData;

    private String reportedTime;

    private String receiveTime;

    private String traceId;

}

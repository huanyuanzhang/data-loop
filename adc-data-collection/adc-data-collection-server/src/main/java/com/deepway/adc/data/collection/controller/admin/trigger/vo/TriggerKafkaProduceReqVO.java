package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

@Data
public class TriggerKafkaProduceReqVO {

    @NotBlank
    private String topic;

    private String key;

    @NotNull
    private Object payload;

}
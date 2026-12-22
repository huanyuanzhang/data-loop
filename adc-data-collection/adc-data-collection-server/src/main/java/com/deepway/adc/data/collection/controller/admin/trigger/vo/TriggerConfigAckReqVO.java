package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

@Data
public class TriggerConfigAckReqVO {

    @NotBlank
    private String deliveryId;

    @NotBlank
    private String configId;

    @NotNull
    private Integer version;

    @NotBlank
    private String status;

    private Integer activeVersion;

    private String errorReason;

    private String engineVersion;

}

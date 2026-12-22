package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import jakarta.validation.constraints.NotNull;
import lombok.Data;

@Data
public class TriggerRollbackReqVO {
    private String configId;

    @NotNull
    private Integer targetVersion;

    private String comment;

}

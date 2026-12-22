package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

/**
 * 配置版本引用的规则版本引用。
 */
@Data
public class TriggerDefRef {

    @NotEmpty
    private String triggerId;

    @NotNull
    private Integer version;

}

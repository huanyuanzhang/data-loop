package com.deepway.adc.data.management.controller.admin.layout.vo;

import lombok.Data;

import javax.validation.constraints.NotNull;

@Data
public class SaveLayoutConfigVO {

    private Long id;

    private String bagName;

    @NotNull(message = "配置名称不能为空")
    private String configName;

    @NotNull(message = "配置类型不能为空")
    private String configType;

    @NotNull(message = "配置内容不能为空")
    private String configJson;

    private String userId;

    private String apiType = "inner";
}

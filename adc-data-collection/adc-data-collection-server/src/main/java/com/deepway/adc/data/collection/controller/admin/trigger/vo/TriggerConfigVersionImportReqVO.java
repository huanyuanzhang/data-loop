package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

import java.util.Map;

@Schema(description = "管理后台 - Trigger 配置版本 JSON 导入 Request VO")
@Data
public class TriggerConfigVersionImportReqVO {

    @NotEmpty
    @Schema(description = "目标配置 ID")
    private String configId;

    @NotNull
    @Schema(description = "导入的完整配置 JSON，后端从中提取 triggers、global_settings、signal_sources、gray_release_rules")
    private Map<String, Object> configJson;

    @Schema(description = "备注")
    private String comment;

}

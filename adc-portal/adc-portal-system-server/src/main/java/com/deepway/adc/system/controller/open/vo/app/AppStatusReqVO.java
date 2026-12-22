package com.deepway.adc.system.controller.open.vo.app;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

@Schema(description = "管理后台 - 开放平台应用启用/禁用 Request VO")
@Data
public class AppStatusReqVO {

    @Schema(description = "应用主键", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotNull(message = "应用ID不能为空")
    private Long id;

    @Schema(description = "启用状态：1=启用，2=禁用", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotNull(message = "启用状态不能为空")
    private Integer enabledStatus;

}

package com.deepway.adc.system.controller.open.vo.servicegroup;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

@Schema(description = "管理后台 - 开放平台服务组加入 API Request VO")
@Data
public class ServiceGroupApiReqVO {

    @Schema(description = "服务组主键", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotNull(message = "服务组ID不能为空")
    private Long groupId;

    @Schema(description = "API 主键", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotNull(message = "API ID不能为空")
    private Long apiId;

}

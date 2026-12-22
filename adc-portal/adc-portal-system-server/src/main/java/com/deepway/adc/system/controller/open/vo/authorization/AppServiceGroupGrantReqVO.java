package com.deepway.adc.system.controller.open.vo.authorization;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

import java.time.LocalDateTime;

@Schema(description = "管理后台 - 开放平台应用授予服务组 Request VO")
@Data
public class AppServiceGroupGrantReqVO {

    @Schema(description = "应用主键", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotNull(message = "应用ID不能为空")
    private Long appId;

    @Schema(description = "服务组主键", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotNull(message = "服务组ID不能为空")
    private Long groupId;

    @Schema(description = "过期时间，不填表示永不过期")
    private LocalDateTime expireAt;

}

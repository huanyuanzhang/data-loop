package com.deepway.adc.data.collection.api.tagging.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import lombok.Data;

/**
 * 打标台登录 Request DTO。访问码是人员级凭证，planNo 指定要进入的共享计划。
 */
@Schema(description = "打标台 - 登录 Request DTO")
@Data
public class TagStationLoginReqDTO {

    @Schema(description = "8 位访问码", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotBlank(message = "访问码不能为空")
    private String accessCode;

    @Schema(description = "计划号，来自共享链接", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotBlank(message = "计划号不能为空")
    private String planNo;
}

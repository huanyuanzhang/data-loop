package com.deepway.adc.data.management.controller.admin.viz.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import lombok.Data;

import java.io.Serializable;

/**
 * clip 目录上传凭证请求 VO
 */
@Data
@Schema(description = "clip 目录上传凭证请求")
public class VizStsTokenReqVO implements Serializable {

    @Schema(description = "clip 根路径（bos:/bucket/clips/.../clip_xxx）", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotBlank(message = "clipRoot 不能为空")
    private String clipRoot;

    @Schema(description = "凭证有效期（秒），默认 3600")
    @Min(value = 60, message = "有效期最少 60 秒")
    @Max(value = 7200, message = "有效期最多 7200 秒")
    private Integer durationSeconds = 3600;
}

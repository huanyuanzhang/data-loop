package com.deepway.adc.datamini.controller.vo.tag;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import lombok.Data;

/**
 * 标签树发布审核请求 VO。
 */
@Schema(description = "管理后台 - 标签树版本审核 Request VO")
@Data
public class TagVersionReviewReqVO {

    @Schema(description = "待审核的版本编码。", requiredMode = Schema.RequiredMode.REQUIRED, example = "v1.0.1")
    @NotBlank(message = "版本编码不能为空")
    @Pattern(regexp = "^v\\d+\\.\\d+\\.\\d+$", message = "版本编码格式必须为 v1.0.0")
    private String versionCode;

    @Schema(description = "审核是否通过。")
    @NotNull(message = "审核结果不能为空")
    private Boolean approved;

    @Schema(description = "审核驳回原因，审核不通过时填写。")
    private String rejectReason;
}

package com.deepway.adc.data.management.controller.admin.clip.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import lombok.Data;

/**
 * 撤销 Clip 指定任务类型 GT 版本交付 Request VO
 */
@Schema(description = "撤销 Clip 指定任务类型 GT 版本交付 Request VO")
@Data
public class ClipGtRevokeReqVO {

    @Schema(description = "Clip 编号", requiredMode = Schema.RequiredMode.REQUIRED, example = "clip_E2520_0038")
    @NotBlank(message = "clipNo 不能为空")
    private String clipNo;

    @Schema(description = "标注任务类型（GT 产物名称，同时是 label_status 的 jsonb key）",
            requiredMode = Schema.RequiredMode.REQUIRED, example = "3d_fusion")
    @NotBlank(message = "taskType 不能为空")
    private String taskType;

    @Schema(description = "GT 版本（与产物 producer_version 对应，大小写不敏感）",
            requiredMode = Schema.RequiredMode.REQUIRED, example = "V1")
    @NotBlank(message = "gtVersion 不能为空")
    private String gtVersion;

}

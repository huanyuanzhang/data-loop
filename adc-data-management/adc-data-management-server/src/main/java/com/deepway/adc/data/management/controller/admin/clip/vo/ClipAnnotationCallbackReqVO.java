package com.deepway.adc.data.management.controller.admin.clip.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

@Schema(description = "管理后台 - Clip 标注回传 Request VO")
@Data
public class ClipAnnotationCallbackReqVO {

    @Schema(description = "Clip 编号", requiredMode = Schema.RequiredMode.REQUIRED, example = "clip_E2521_20260901_120000_120030")
    @NotBlank(message = "clipNo 不能为空")
    private String clipNo;

    @Schema(description = "任务类型", requiredMode = Schema.RequiredMode.REQUIRED, example = "3d_fusion")
    @NotBlank(message = "taskType 不能为空")
    private String taskType;

    @Schema(description = "标注状态：1=标注中 2=已验收", requiredMode = Schema.RequiredMode.REQUIRED, example = "1")
    @NotNull(message = "labelStatus 不能为空")
    private Integer labelStatus;

    @Schema(description = "GT 版本，labelStatus=2（已验收）时必填", example = "V1")
    private String gtVersion;

    @Schema(description = "GT 数据路径，labelStatus=2（已验收）时必填", example = "bos:/bucket/gt/clip_xxx/3d_fusion")
    private String gtPath;

}

package com.deepway.adc.data.management.controller.admin.clip.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.util.List;

/**
 * 批量删除 Clip label_status 指定任务类型键 Request VO
 */
@Schema(description = "批量删除 Clip label_status 指定任务类型键 Request VO")
@Data
public class ClipLabelStatusDeleteReqVO {

    @Schema(description = "Clip 编号列表（去重后单次最多 1000 个）", requiredMode = Schema.RequiredMode.REQUIRED, example = "[\"clip_E2520_0038\"]")
    @NotEmpty(message = "clipNos 不能为空")
    @Size(max = 1000, message = "clipNos 单次最多 1000 个")
    private List<String> clipNos;

    @Schema(description = "标注任务类型（label_status 的 jsonb key，删除后该 Clip 视为未送该类型标）", requiredMode = Schema.RequiredMode.REQUIRED, example = "3d_fusion")
    @NotBlank(message = "taskType 不能为空")
    private String taskType;
}

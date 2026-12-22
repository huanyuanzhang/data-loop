package com.deepway.adc.data.management.controller.admin.dataset.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import lombok.Data;

@Schema(description = "管理后台 - 数据集版本变更说明更新 Request VO")
@Data
public class DatasetVersionUpdateDescriptionReqVO {

    @Schema(description = "版本 ID", requiredMode = Schema.RequiredMode.REQUIRED, example = "1")
    @NotNull(message = "版本 ID 不能为空")
    private Long versionId;

    @Schema(description = "变更说明", example = "修复 xxx，新增 yyy")
    @Size(max = 500, message = "变更说明不能超过 500 个字符")
    private String description;
}

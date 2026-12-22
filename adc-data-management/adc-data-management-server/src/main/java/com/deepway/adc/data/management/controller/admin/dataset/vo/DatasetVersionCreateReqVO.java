package com.deepway.adc.data.management.controller.admin.dataset.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

@Schema(description = "管理后台 - 数据集版本创建 Request VO")
@Data
public class DatasetVersionCreateReqVO {

    @Schema(description = "数据集 ID", requiredMode = Schema.RequiredMode.REQUIRED, example = "1")
    @NotNull(message = "数据集 ID 不能为空")
    private Long datasetId;

    @Schema(description = "描述", example = "v1 初始版本")
    private String description;

    @Schema(description = "变更摘要（JSON 字符串）", example = "{}")
    private String changeSummary;

    @Schema(description = "元数据（JSON 字符串）", example = "{}")
    private String metadata;
}

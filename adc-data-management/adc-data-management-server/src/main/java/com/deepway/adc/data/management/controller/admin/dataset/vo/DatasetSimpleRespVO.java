package com.deepway.adc.data.management.controller.admin.dataset.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;

@Schema(description = "管理后台 - 数据集精简信息（含已发布版本）Response VO")
@Data
public class DatasetSimpleRespVO {

    @Schema(description = "数据集 ID", requiredMode = Schema.RequiredMode.REQUIRED, example = "1")
    private Long id;

    @Schema(description = "数据集名称", requiredMode = Schema.RequiredMode.REQUIRED, example = "仿真场景数据集")
    private String name;

    @Schema(description = "数据集编号", requiredMode = Schema.RequiredMode.REQUIRED, example = "DS20260901001")
    private String datasetNo;

    @Schema(description = "已发布版本列表")
    private List<DatasetSimpleVersionRespVO> versions;

}

package com.deepway.adc.data.management.controller.admin.dataset.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

@Schema(description = "管理后台 - 新建数据集前预览总览 Response VO")
@Data
public class DatasetPreviewOverviewRespVO {

    @Schema(description = "来源类型：MINING | MANUAL", example = "MINING")
    private String sourceType;

    @Schema(description = "总数（MINING 为挖掘任务最新轮命中总数，MANUAL 为传入 clipNo 数）", example = "5000")
    private Long total;

    @Schema(description = "校验通过数（可入集）", example = "4200")
    private Long passCount;

    @Schema(description = "校验失败数（不可入集）", example = "800")
    private Long failedCount;

}

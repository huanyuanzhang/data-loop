package com.deepway.adc.data.management.controller.admin.dataset.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

@Schema(description = "管理后台 - GT 数据集批量添加条目 Response VO")
@Data
public class DatasetGtItemBatchAddRespVO {

    @Schema(description = "数据集 ID", example = "1")
    private Long datasetId;

    @Schema(description = "数据集编号", example = "DS-CLIP-GT-traffic_light-20260909120000")
    private String datasetNo;

    @Schema(description = "写入的版本 ID（草稿 BUILDING）", example = "10")
    private Long versionId;

    @Schema(description = "本次实际新增条目数（已存在的 clipNo 跳过）", example = "100")
    private Integer addedCount;
}

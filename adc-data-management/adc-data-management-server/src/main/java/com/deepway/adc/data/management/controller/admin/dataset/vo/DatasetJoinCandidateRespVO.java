package com.deepway.adc.data.management.controller.admin.dataset.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

@Schema(description = "管理后台 - 可加入数据集候选 Response VO")
@Data
public class DatasetJoinCandidateRespVO {

    @Schema(description = "数据集 ID", requiredMode = Schema.RequiredMode.REQUIRED, example = "1")
    private Long id;

    @Schema(description = "数据集编号")
    private String datasetNo;

    @Schema(description = "数据集名称")
    private String name;

    @Schema(description = "数据集类型：CLIP | SLICE_DATA")
    private String datasetType;

    @Schema(description = "使用类型：GENERAL | ANNOTATION | GT | TRAINING | EVALUATION | SIMULATION")
    private String usageType;

    @Schema(description = "来源类型")
    private String sourceType;

    @Schema(description = "任务类型")
    private String taskType;

    @Schema(description = "状态：ACTIVE | LOCKED | ARCHIVED")
    private String status;

    @Schema(description = "最新条目数（存在草稿（BUILDING）时取草稿的条目数，否则取最新已发布版本）")
    private Integer itemCount;

    @Schema(description = "是否存在草稿（BUILDING）（true=加入该版本，false=自动创建新版本）")
    private Boolean buildingExists;

    @Schema(description = "目标版本号：草稿（BUILDING）的版本号或自动创建的下一版本号")
    private String targetVersionNo;
}

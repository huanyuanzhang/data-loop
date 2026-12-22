package com.deepway.adc.data.management.controller.admin.dataset.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;

@Schema(description = "管理后台 - 数据集 Response VO")
@Data
public class DatasetRespVO {

    @Schema(description = "主键", requiredMode = Schema.RequiredMode.REQUIRED, example = "1")
    private Long id;

    @Schema(description = "数据集编号", requiredMode = Schema.RequiredMode.REQUIRED)
    private String datasetNo;

    @Schema(description = "数据集名称")
    private String name;

    @Schema(description = "描述")
    private String description;

    @Schema(description = "数据集类型：CLIP | SLICE_DATA")
    private String datasetType;

    @Schema(description = "使用类型：GENERAL | ANNOTATION | GT | TRAINING | EVALUATION | SIMULATION")
    private String usageType;

    @Schema(description = "来源类型：MINING | MANUAL | COLLECTION | IMPORT | DERIVED")
    private String sourceType;

    @Schema(description = "来源 ID")
    private String sourceRefId;

    @Schema(description = "任务类型")
    private String taskType;

    @Schema(description = "最新版本 ID")
    private Long latestVersionId;

    @Schema(description = "最新版本号")
    private String latestVersionNo;

    @Schema(description = "最新版本状态")
    private String latestVersionStatus;

    @Schema(description = "最新版本预热状态：PENDING | RUNNING | SUCCEEDED | PARTIAL | FAILED | CANCELLED")
    private String preheatStatus;

    @Schema(description = "最新版本使用类型：SIMULATION 仿真 | REPLAY 回灌", example = "SIMULATION")
    private String latestVersionUseType;

    @Schema(description = "最新版本条目数")
    private Integer latestItemCount;

    @Schema(description = "最新版本更新时间")
    private LocalDateTime latestVersionTime;

    @Schema(description = "状态：ACTIVE | LOCKED | ARCHIVED")
    private String status;

    @Schema(description = "可见性：PRIVATE | TENANT | PUBLIC")
    private String visibility;

    @Schema(description = "标签（JSONB）")
    private String tags;

    @Schema(description = "元数据（JSONB）")
    private String metadata;

    @Schema(description = "创建人 ID")
    private String creator;

    @Schema(description = "创建人姓名")
    private String creatorName;

    @Schema(description = "创建时间")
    private LocalDateTime createTime;

    @Schema(description = "更新时间")
    private LocalDateTime updateTime;
}

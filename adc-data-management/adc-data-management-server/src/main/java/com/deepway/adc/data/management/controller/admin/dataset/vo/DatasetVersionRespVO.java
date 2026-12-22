package com.deepway.adc.data.management.controller.admin.dataset.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;

@Schema(description = "管理后台 - 数据集版本 Response VO")
@Data
public class DatasetVersionRespVO {

    @Schema(description = "主键", requiredMode = Schema.RequiredMode.REQUIRED, example = "1")
    private Long id;

    @Schema(description = "数据集 ID")
    private Long datasetId;

    @Schema(description = "版本号")
    private String versionNo;

    @Schema(description = "状态：BUILDING（草稿）| RELEASED（已发布）| DEPRECATED（已废弃）")
    private String status;

    @Schema(description = "条目数量")
    private Integer itemCount;

    @Schema(description = "总大小（字节）")
    private Long totalSizeBytes;

    @Schema(description = "清单文件 URI")
    private String manifestUri;

    @Schema(description = "清单校验和")
    private String manifestChecksum;

    @Schema(description = "冻结时间")
    private LocalDateTime freezeTime;

    @Schema(description = "发布时间")
    private LocalDateTime releaseTime;

    @Schema(description = "描述")
    private String description;

    @Schema(description = "变更摘要（JSONB）")
    private String changeSummary;

    @Schema(description = "统计信息（JSONB）")
    private String statistics;

    @Schema(description = "Pipeline 实例 ID")
    private Long pipelineInstanceId;

    @Schema(description = "元数据（JSONB）")
    private String metadata;

    @Schema(description = "挖掘轮次号")
    private String miningRound;

    @Schema(description = "使用类型：SIMULATION 仿真 | REPLAY 回灌", example = "SIMULATION")
    private String useType;

    @Schema(description = "预热状态：PENDING | RUNNING | SUCCEEDED | PARTIAL | FAILED | CANCELLED")
    private String preheatStatus;

    @Schema(description = "创建时间")
    private LocalDateTime createTime;

    @Schema(description = "更新时间")
    private LocalDateTime updateTime;
}

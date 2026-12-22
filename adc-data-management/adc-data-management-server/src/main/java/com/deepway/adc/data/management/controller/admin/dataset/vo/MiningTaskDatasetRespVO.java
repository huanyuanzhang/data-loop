package com.deepway.adc.data.management.controller.admin.dataset.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

@Schema(description = "管理后台 - 挖掘任务绑定的数据集（含导入轮次） Response VO")
@Data
public class MiningTaskDatasetRespVO {

    @Schema(description = "挖掘任务 ID", example = "12")
    private Long miningTaskId;

    @Schema(description = "数据集 ID", example = "1001")
    private Long datasetId;

    @Schema(description = "数据集编号", example = "DS-CLIP-GT-20260901103000")
    private String datasetNo;

    @Schema(description = "数据集名称", example = "mining_task_12_hits")
    private String datasetName;

    @Schema(description = "数据集状态：ACTIVE | LOCKED | ARCHIVED", example = "ACTIVE")
    private String datasetStatus;

    @Schema(description = "最新版本 ID", example = "2001")
    private Long latestVersionId;

    @Schema(description = "最新版本号", example = "v3")
    private String latestVersionNo;

    @Schema(description = "最新版本状态：BUILDING（草稿）| RELEASED（已发布）| DEPRECATED（已废弃）", example = "BUILDING")
    private String latestVersionStatus;

    @Schema(description = "最新版本对应的挖掘轮次", example = "3")
    private String latestMiningRound;

    @Schema(description = "最新版本时间（RELEASED 取冻结时间，否则取更新时间）")
    private LocalDateTime latestVersionTime;

    @Schema(description = "该数据集所有导入轮次列表（按轮次升序）")
    private List<ImportRoundVO> rounds;

    @Schema(description = "导入轮次信息")
    @Data
    public static class ImportRoundVO {

        @Schema(description = "挖掘轮次", example = "3")
        private String round;

        @Schema(description = "导入任务状态：PENDING | QUEUED | RUNNING | SUCCESS | FAILED", example = "SUCCESS")
        private String status;

        @Schema(description = "该轮次数据加入的版本 ID", example = "2001")
        private Long versionId;

        @Schema(description = "该轮次数据加入的版本号", example = "v3")
        private String versionNo;

        @Schema(description = "导入结束时间（未结束为 null）")
        private LocalDateTime endTime;

    }

}

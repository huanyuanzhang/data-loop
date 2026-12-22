package com.deepway.adc.data.management.controller.admin.dataset.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

@Schema(description = "管理后台 - GT 数据集信息（按任务类型查询）Response VO")
@Data
public class DatasetGtInfoRespVO {

    @Schema(description = "数据集 ID", example = "1")
    private Long datasetId;

    @Schema(description = "数据集编号", example = "DS-CLIP-GT-traffic_light-20260909120000")
    private String datasetNo;

    @Schema(description = "数据集名称", example = "gt_traffic_light")
    private String name;

    @Schema(description = "任务类型", example = "traffic_light")
    private String taskType;

    @Schema(description = "数据集状态：ACTIVE | LOCKED | ARCHIVED", example = "ACTIVE")
    private String status;

    @Schema(description = "最新版本 ID", example = "10")
    private Long latestVersionId;

    @Schema(description = "最新版本编号", example = "V3")
    private String latestVersionNo;

    @Schema(description = "最新版本状态：BUILDING（草稿）| RELEASED（已发布）", example = "BUILDING")
    private String latestVersionStatus;

    @Schema(description = "最新版本条目数", example = "1024")
    private Integer latestItemCount;
}

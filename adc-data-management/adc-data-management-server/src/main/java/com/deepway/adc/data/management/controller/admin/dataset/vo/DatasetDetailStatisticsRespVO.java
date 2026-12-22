package com.deepway.adc.data.management.controller.admin.dataset.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

@Schema(description = "管理后台 - 数据集详情统计 Response VO")
@Data
public class DatasetDetailStatisticsRespVO {

    @Schema(description = "数据集 ID", example = "1")
    private Long datasetId;

    @Schema(description = "最新版本 ID", example = "10")
    private Long latestVersionId;

    @Schema(description = "最新版本 clip 数", example = "1200")
    private Long clipCount;

    @Schema(description = "总帧数（各 clip 的 aligned.index/annotation_10hz 产物 metadata.frame_count 求和）", example = "360000")
    private Long frameCount;

    @Schema(description = "总时长（秒），clip 数 * 30s", example = "36000")
    private Long durationSec;

}

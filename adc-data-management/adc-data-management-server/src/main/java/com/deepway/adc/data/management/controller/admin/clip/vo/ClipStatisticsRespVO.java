package com.deepway.adc.data.management.controller.admin.clip.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.Map;

@Schema(description = "管理后台 - Clip 统计卡片 Response VO")
@Data
public class ClipStatisticsRespVO {

    @Schema(description = "Clip 总数")
    private Long totalCount;

    @Schema(description = "今日新增 Clip 数")
    private Long todayNewCount;

    @Schema(description = "处理完成数（STANDARDIZED）")
    private Long standardizedCount;

    @Schema(description = "处理完成率（百分比，保留两位小数）")
    private Double standardizedRate;

    @Schema(description = "各质检状态数量，key 为状态值（UNKNOWN/PASS/WARNING/FAIL），value 为数量")
    private Map<String, Long> qualityStatusCountMap;

    @Schema(description = "质检通过率（百分比，保留两位小数）")
    private Double qualityPassRate;

    @Schema(description = "各生命周期状态数量，key 为状态值（ACTIVE/ARCHIVED/DEPRECATED），value 为数量")
    private Map<String, Long> lifecycleStatusCountMap;

}

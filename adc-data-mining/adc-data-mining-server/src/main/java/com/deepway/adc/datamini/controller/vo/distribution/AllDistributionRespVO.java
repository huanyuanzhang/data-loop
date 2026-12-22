package com.deepway.adc.datamini.controller.vo.distribution;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

/**
 * 全量分布统计响应 — 聚合标签/时间/质量三种分布
 * <p>
 * 每个子分布独立执行，部分失败时对应字段为 null，失败明细记录在 errors 中。
 */
@Schema(description = "全量分布统计响应")
@Data
@NoArgsConstructor
@AllArgsConstructor
public class AllDistributionRespVO {

    @Schema(description = "总 clip 数")
    private long total;

    @Schema(description = "标签分布")
    private TagDistributionRespVO tagDistribution;

    @Schema(description = "时间分布")
    private TimeDistributionRespVO timeDistribution;

    @Schema(description = "质量分布")
    private QualityDistributionRespVO qualityDistribution;

    @Schema(description = "子分布失败错误列表")
    private List<DistributionError> errors;

    @Schema(description = "分布错误明细")
    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class DistributionError {

        @Schema(description = "分布类型（TAG / TIME / QUALITY）", example = "TAG")
        private String type;

        @Schema(description = "错误类别（CIRCUIT_OPEN / TIMEOUT / ERROR）", example = "TIMEOUT")
        private String kind;

        @Schema(description = "错误描述", example = "source_timeout:dist-tag")
        private String error;

    }
}

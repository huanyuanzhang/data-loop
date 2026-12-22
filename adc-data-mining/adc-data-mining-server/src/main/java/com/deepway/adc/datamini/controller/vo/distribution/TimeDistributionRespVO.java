package com.deepway.adc.datamini.controller.vo.distribution;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

/**
 * 时间分布响应
 */
@Schema(description = "时间分布响应")
@Data
@NoArgsConstructor
@AllArgsConstructor
public class TimeDistributionRespVO {

    @Schema(description = "时间分布桶列表")
    private List<TimeBucket> buckets;

    @Schema(description = "时间分布桶")
    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class TimeBucket {

        @Schema(description = "时间标签", example = "2025-01-15")
        private String timeLabel;

        @Schema(description = "桶起始时间（ISO 8601）")
        private String start;

        @Schema(description = "桶结束时间（ISO 8601）")
        private String end;

        @Schema(description = "数量")
        private long count;

        @Schema(description = "占比", example = "12.30%")
        private String percentage;

    }
}

package com.deepway.adc.datamini.controller.vo.distribution;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

/**
 * 分布桶规格
 */
@Data
@Schema(description = "分布桶规格")
public class BucketSpecReqVO {

    @Schema(description = "最大桶数", example = "50")
    private Integer maxBuckets;

    @Schema(description = "标签类别编码（按标签值分组时使用）", example = "cate_ego_basic_status")
    private String tagCategory;

    @Schema(description = "时间分桶粒度（HOUR / DAY / WEEK / MONTH）", example = "DAY")
    private String interval;

    @Schema(description = "桶起始时间（ISO 8601）", example = "2025-01-01T00:00:00Z")
    private String startTime;

    @Schema(description = "桶结束时间（ISO 8601）", example = "2025-01-31T23:59:59Z")
    private String endTime;
}

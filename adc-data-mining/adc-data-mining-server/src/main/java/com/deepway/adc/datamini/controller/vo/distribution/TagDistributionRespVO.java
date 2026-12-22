package com.deepway.adc.datamini.controller.vo.distribution;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

/**
 * 标签分布响应
 */
@Schema(description = "标签分布响应")
@Data
@NoArgsConstructor
@AllArgsConstructor
public class TagDistributionRespVO {

    @Schema(description = "标签分布桶列表")
    private List<TagBucket> buckets;

    @Schema(description = "标签分布桶")
    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class TagBucket {

        @Schema(description = "类别编码")
        private String categoryCode;

        @Schema(description = "标签编码")
        private String tagCode;

        @Schema(description = "标签名称")
        private String tagName;

        @Schema(description = "标签值")
        private String tagValue;

        @Schema(description = "数量")
        private long count;

        @Schema(description = "占比", example = "25.50%")
        private String percentage;

    }
}

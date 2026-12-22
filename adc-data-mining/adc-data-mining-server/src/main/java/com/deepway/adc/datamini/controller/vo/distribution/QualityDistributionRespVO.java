package com.deepway.adc.datamini.controller.vo.distribution;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * 质量分布响应
 */
@Schema(description = "质量分布响应")
@Data
@NoArgsConstructor
@AllArgsConstructor
public class QualityDistributionRespVO {

    @Schema(description = "通过数量")
    private long passCount;

    @Schema(description = "告警数量")
    private long warningCount;

    @Schema(description = "失败数量")
    private long failCount;

    @Schema(description = "未知数量")
    private long unknownCount;

    @Schema(description = "总数")
    private long total;

    @Schema(description = "通过占比", example = "75.00%")
    private String passPercentage;

    @Schema(description = "告警占比", example = "10.00%")
    private String warningPercentage;

    @Schema(description = "失败占比", example = "5.00%")
    private String failPercentage;

    @Schema(description = "未知占比", example = "10.00%")
    private String unknownPercentage;

}

package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import lombok.Data;

/**
 * Trigger 配置发布失败暂停阈值。
 */
@Data
@Schema(description = "Trigger 配置发布失败暂停阈值")
public class TriggerFailurePauseThresholdVO {

    @Schema(description = "最大失败车辆数，达到后暂停整个发布", example = "5")
    @Min(1)
    private Integer maxFailureCount;

    @Schema(description = "最大失败率百分比，达到后暂停整个发布", example = "20")
    @Min(1)
    @Max(100)
    private Integer maxFailureRatePercent;

    @Schema(description = "校验类错误次数阈值，达到后暂停整个发布", example = "3")
    @Min(1)
    private Integer checksumErrorCount;

}

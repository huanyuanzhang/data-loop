package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.Min;
import lombok.Data;

/**
 * Trigger 配置下发单车重试策略。
 */
@Data
@Schema(description = "Trigger 配置下发单车重试策略")
public class TriggerRetryStrategyVO {

    @Schema(description = "单车最大重试次数，0 表示不重试", example = "3")
    @Min(0)
    private Integer maxRetries;

    @Schema(description = "重试间隔秒数，未传默认 30 秒", example = "30")
    @Min(1)
    private Integer retryIntervalSeconds;

}

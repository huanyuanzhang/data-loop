package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import lombok.Data;

/**
 * 条件导入扇出补扫作业参数（D-04 / D-08）：可空取系统默认。
 */
@Data
@Schema(description = "条件导入扇出补扫作业参数（可空取系统默认）")
public class TaggerGapImportDispatchParamsVO {

    @Schema(description = "单页发起 clip 数（1~1000，null 取系统默认）")
    @Min(value = 1, message = "batchSize 须 >= 1")
    @Max(value = 1000, message = "batchSize 上限 1000（对齐平台单批约束）")
    private Integer batchSize;

    @Schema(description = "分批节奏子预算：单作业单调度周期发起页数（null 取系统默认，D-08）")
    @Min(value = 1, message = "rateLimit 须 >= 1")
    private Integer rateLimit;

    @Schema(description = "发起后等待回调的超时阈值秒（null 取系统默认）")
    @Min(value = 60, message = "dispatchTimeoutSec 须 >= 60")
    private Integer dispatchTimeoutSec;
}

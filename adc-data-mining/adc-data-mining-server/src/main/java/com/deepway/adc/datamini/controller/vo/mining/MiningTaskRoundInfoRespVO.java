package com.deepway.adc.datamini.controller.vo.mining;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * 挖掘任务轮次精简信息（6.5 列表项内嵌；仅轮次/时间/总量/增量，控制响应体）
 */
@Data
@Schema(description = "挖掘任务轮次信息")
public class MiningTaskRoundInfoRespVO {

    @Schema(description = "轮次编号", example = "1")
    private Integer roundNo;

    @Schema(description = "开始时间")
    private LocalDateTime startTime;

    @Schema(description = "结束时间")
    private LocalDateTime endTime;

    @Schema(description = "本轮查询命中总量")
    private Long hitCount;

    @Schema(description = "本轮新增数")
    private Long incrementCount;
}

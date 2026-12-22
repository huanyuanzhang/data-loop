package com.deepway.adc.datamini.controller.vo.mining;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

/**
 * 挖掘任务最新轮次响应（4.5 / 6.3）
 * <p>
 * latestRound 为 null 表示任务从未派发过（PENDING 且轮次行尚未创建），前端按「排队中」展示。
 */
@Data
@Schema(description = "挖掘任务最新轮次响应")
public class MiningTaskLatestRoundRespVO {

    @Schema(description = "任务编号", example = "MT20250115001")
    private String taskNo;

    @Schema(description = "任务名称", example = "高速场景挖掘任务")
    private String taskName;

    @Schema(description = "任务状态", example = "RUNNING")
    private String status;

    @Schema(description = "总命中数量")
    private Long totalHitCount;

    @Schema(description = "当前轮次")
    private Integer totalRounds;

    @Schema(description = "最新轮次详情（null = 尚未派发）")
    private MiningTaskRoundRespVO latestRound;
}

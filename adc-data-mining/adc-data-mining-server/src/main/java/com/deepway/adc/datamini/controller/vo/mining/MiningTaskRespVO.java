package com.deepway.adc.datamini.controller.vo.mining;

import com.fasterxml.jackson.databind.JsonNode;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 挖掘任务基础 VO（列表项，6.5）
 * <p>
 * latestIncrementCount 直读任务表冷存字段，不 JOIN 轮次表（避免 N+1）。
 */
@Data
@Schema(description = "挖掘任务列表项")
public class MiningTaskRespVO {

    @Schema(description = "任务 ID")
    private Long id;

    @Schema(description = "任务编号", example = "MT20250115001")
    private String taskNo;

    @Schema(description = "任务名称", example = "高速场景挖掘任务")
    private String taskName;

    @Schema(description = "备注")
    private String remark;

    @Schema(description = "是否每日自动续跑")
    private Boolean dailyRerun;

    @Schema(description = "任务状态", example = "RUNNING")
    private String status;

    @Schema(description = "创建人", example = "admin")
    private String creator;

    @Schema(description = "总命中数量")
    private Long totalHitCount;

    @Schema(description = "当前轮次")
    private Integer totalRounds;

    @Schema(description = "最新轮次增量计数")
    private Long latestIncrementCount;

    @Schema(description = "最近错误信息")
    private String lastError;

    @Schema(description = "轮次信息列表（仅轮次/时间/总量/增量；空 = 尚未派发）")
    private List<MiningTaskRoundInfoRespVO> rounds;

    @Schema(description = "条件快照（JSON）")
    private JsonNode conditionSnapshot;

    @Schema(description = "创建时间")
    private LocalDateTime createTime;

    @Schema(description = "更新时间")
    private LocalDateTime updateTime;
}

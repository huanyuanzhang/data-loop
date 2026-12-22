package com.deepway.adc.datamini.controller.vo.mining;

import com.fasterxml.jackson.databind.JsonNode;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 挖掘任务详情 VO（6.4；创建响应 6.1 也复用它，rounds 为空）
 * <p>
 * conditionSnapshot 为快照原样回显（JSON 对象，含 collectTime/metadataFilter/tagFilter）；
 * rounds 默认只返回最近 N 轮（建议 20），不含各轮 increment_preview（体积大，只在 6.3 返回）。
 */
@Data
@Schema(description = "挖掘任务详情")
public class MiningTaskDetailRespVO {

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

    @Schema(description = "条件快照（原样回显）")
    private JsonNode conditionSnapshot;

    @Schema(description = "轮次历史列表")
    private List<MiningTaskRoundRespVO> rounds;

    @Schema(description = "创建时间")
    private LocalDateTime createTime;

    @Schema(description = "更新时间")
    private LocalDateTime updateTime;
}

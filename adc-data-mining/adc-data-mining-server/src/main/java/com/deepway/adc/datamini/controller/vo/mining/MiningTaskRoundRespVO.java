package com.deepway.adc.datamini.controller.vo.mining;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 挖掘任务轮次 VO（4.5 / 6.4 轮次历史）
 */
@Data
@Schema(description = "挖掘任务轮次信息")
public class MiningTaskRoundRespVO {

    @Schema(description = "轮次编号", example = "1")
    private Integer roundNo;

    @Schema(description = "轮次状态", example = "RUNNING")
    private String status;

    @Schema(description = "本轮查询命中总数")
    private Long hitCount;

    @Schema(description = "本轮新增数")
    private Long incrementCount;

    @Schema(description = "已处理页数")
    private Integer pageCount;

    @Schema(description = "本轮增量预览 clipNo 列表")
    private List<String> incrementPreview;

    @Schema(description = "开始时间")
    private LocalDateTime startTime;

    @Schema(description = "结束时间")
    private LocalDateTime endTime;

    @Schema(description = "错误信息")
    private String errorMsg;
}

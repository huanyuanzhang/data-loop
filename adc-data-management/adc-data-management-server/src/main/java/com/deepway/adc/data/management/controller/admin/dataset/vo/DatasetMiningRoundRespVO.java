package com.deepway.adc.data.management.controller.admin.dataset.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;

@Schema(description = "管理后台 - 挖掘任务最新轮次情况 Response VO（数据集最新版本轮次落后时返回）")
@Data
public class DatasetMiningRoundRespVO {

    @Schema(description = "挖掘任务编号")
    private String taskNo;

    @Schema(description = "挖掘任务名称")
    private String taskName;

    @Schema(description = "任务运行状态：PENDING / RUNNING / SUCCESS / FAILED")
    private String taskStatus;

    @Schema(description = "历史累计命中总数（所有轮次去重后的 clip 总量）")
    private Integer totalHitCount;

    @Schema(description = "当前总轮次号")
    private Integer totalRounds;

    @Schema(description = "最新轮次号（从 1 递增）")
    private Integer roundNo;

    @Schema(description = "最新轮次状态：RUNNING / SUCCESS / FAILED")
    private String roundStatus;

    @Schema(description = "本轮查询命中总数（含与历史重复的 clip）")
    private Integer roundHitCount;

    @Schema(description = "本轮新增数（去重后新写入的 clip 数）")
    private Integer roundIncrementCount;

    @Schema(description = "本轮开始执行时间")
    private LocalDateTime roundStartTime;

    @Schema(description = "本轮结束时间；运行中为 null")
    private LocalDateTime roundEndTime;
}

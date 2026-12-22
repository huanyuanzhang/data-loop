package com.deepway.adc.data.management.controller.admin.dataset.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

@Schema(description = "管理后台 - 未绑定数据集的已完成挖掘任务 Response VO")
@Data
public class MiningTaskCandidateRespVO {

    @Schema(description = "挖掘任务 ID", example = "12")
    private Long id;

    @Schema(description = "任务编号", example = "MT20260901140009857")
    private String taskNo;

    @Schema(description = "任务名称", example = "质量_通过_0901_多轮次v1")
    private String taskName;

    @Schema(description = "任务状态：SUCCESS / FAILED 等", example = "SUCCESS")
    private String status;

    @Schema(description = "创建人", example = "李亚歌")
    private String creator;

    @Schema(description = "历史累计命中总数（去重）", example = "160")
    private Integer totalHitCount;

    @Schema(description = "总轮次号", example = "1")
    private Integer totalRounds;

    @Schema(description = "最新一轮新增数", example = "160")
    private Integer latestIncrementCount;

    @Schema(description = "创建时间（毫秒时间戳）", example = "1788242409709")
    private Long createTime;

}

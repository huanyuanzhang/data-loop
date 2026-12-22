package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * 打标账本历史响应（替代 TaggerClipTagHistoryDO 对外透出）
 */
@Data
@Schema(description = "打标账本历史响应")
public class TaggerClipTagHistoryRespVO {

    @Schema(description = "自增主键", example = "1")
    private Long id;

    @Schema(description = "上游业务编号", example = "C20250115001")
    private String clipNo;

    @Schema(description = "Tagger ID", example = "1")
    private Long taggerId;

    @Schema(description = "声明执行的版本", example = "v1.4")
    private String taggerVersion;

    @Schema(description = "流水线 ID", example = "pipeline-001")
    private String pipelineId;

    @Schema(description = "平台回调回传的 tagger_code")
    private String taggerCode;

    @Schema(description = "Tagger 显示名", example = "天气标签器")
    private String taggerName;

    @Schema(description = "平台 run 实例 ID")
    private String pipelineRunId;

    @Schema(description = "任务实际运行的代码版本")
    private String actualCodeVersion;

    @Schema(description = "触发类型")
    private String triggerType;

    @Schema(description = "触发模式")
    private String triggerMode;

    @Schema(description = "发起批次", example = "1001")
    private Long batchId;

    @Schema(description = "归属任务 ID", example = "2001")
    private Long sourceTaskId;

    @Schema(description = "执行状态", example = "SUCCESS")
    private String execStatus;

    @Schema(description = "失败原因分类")
    private String errorCode;

    @Schema(description = "失败详情")
    private String errorMessage;

    @Schema(description = "发起时间")
    private LocalDateTime dispatchedAt;

    @Schema(description = "开始执行时间")
    private LocalDateTime startedAt;

    @Schema(description = "结束时间")
    private LocalDateTime finishedAt;

    @Schema(description = "全链路耗时（毫秒）", example = "3200")
    private Long durationMs;

    @Schema(description = "入账时间")
    private LocalDateTime createdAt;
}

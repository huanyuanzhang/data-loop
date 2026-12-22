package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * FAILED 缺口行（gap 主体 join 最新尝试态与归属任务态）
 */
@Data
@Schema(description = "FAILED 缺口行")
public class TaggerFailedGapRowVO {

    @Schema(description = "gap 主键", example = "1")
    private Long id;

    @Schema(description = "clip 业务编号", example = "clip-001")
    private String clipNo;

    @Schema(description = "tagger ID", example = "1")
    private Long taggerId;

    @Schema(description = "tagger 业务编码", example = "ego_perception")
    private String taggerCode;

    @Schema(description = "缺口类型（FAILED 域）", example = "FAILED")
    private String gapType;

    @Schema(description = "目标版本", example = "v1.0")
    private String targetVersion;

    @Schema(description = "来源类型", example = "CAMERA")
    private String sourceType;

    @Schema(description = "clip 创建时间")
    private LocalDateTime clipCreatedAt;

    @Schema(description = "归属任务 ID（NULL = 无主；挂终态任务 = 滞留待释放）", example = "9")
    private Long taskId;

    @Schema(description = "执行权释放时保留的原归属追溯")
    private Long lastTaskId;

    @Schema(description = "gap 行创建时间")
    private LocalDateTime createdAt;

    @Schema(description = "gap 行更新时间")
    private LocalDateTime updatedAt;

    @Schema(description = "连续失败计数（无尝试事实为 null，语义同 0；达上限不再自动重试）", example = "3")
    private Integer failCount;

    @Schema(description = "最新尝试状态（DISPATCHED = 在途）", example = "FAILED")
    private String attemptStatus;

    @Schema(description = "最新尝试错误码", example = "TIMEOUT")
    private String attemptErrorCode;

    @Schema(description = "归属任务状态（无主行为 null）", example = "COMPLETED")
    private String taskStatus;

    @Schema(description = "归属任务行型（无主行为 null）", example = "REALTIME")
    private String taskType;
}

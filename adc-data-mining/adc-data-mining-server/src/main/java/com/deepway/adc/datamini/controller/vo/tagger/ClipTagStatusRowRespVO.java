package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * 打标最新态分页行响应（替代 ClipTagStatusRowDO 对外透出）
 */
@Data
@Schema(description = "打标最新态分页行响应")
public class ClipTagStatusRowRespVO {

    @Schema(description = "tagger_clip_tag_status 主键", example = "1")
    private Long id;

    @Schema(description = "上游业务编号", example = "C20250115001")
    private String clipNo;

    @Schema(description = "Tagger ID", example = "1")
    private Long taggerId;

    @Schema(description = "Tagger 业务唯一码", example = "weather")
    private String taggerCode;

    @Schema(description = "Tagger 显示名", example = "天气标签器")
    private String taggerName;

    @Schema(description = "Clip 来源类型", example = "ADC")
    private String sourceType;

    // ---------------- A 组 · 达成态 ----------------

    @Schema(description = "当前已达成版本", example = "v1.4")
    private String achievedVersion;

    @Schema(description = "达成时间")
    private LocalDateTime achievedAt;

    @Schema(description = "达成该版本的 history 行 ID", example = "100")
    private Long achievedHistoryId;

    // ---------------- B 组 · 尝试态 ----------------

    @Schema(description = "最近一次尝试的目标版本", example = "v1.5")
    private String attemptVersion;

    @Schema(description = "最近一次尝试的执行状态", example = "SUCCESS")
    private String attemptStatus;

    @Schema(description = "最近一次失败的错误码（超时兜底记 TIMEOUT）")
    private String attemptErrorCode;

    @Schema(description = "最近一次平台 run 实例 ID")
    private String attemptRunId;

    @Schema(description = "最近一次入账的 history 行 ID", example = "101")
    private Long attemptHistoryId;

    @Schema(description = "最新态行更新时间")
    private LocalDateTime updatedAt;

    @Schema(description = "连续失败次数", example = "0")
    private Integer failCount;
}

package com.deepway.adc.datamini.controller.vo.tagger;

import com.deepway.adc.datamini.enums.TaggerCoverageStateEnum;
import com.deepway.adc.datamini.enums.TaggerProgressStateEnum;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * 单 (clip, tagger) 覆盖视图（方案 D 双维度：覆盖情况区块读 coverageState，
 * 最近执行区块读 progressState / attempt*，互不干扰）
 */
@Data
@Schema(description = "单 (clip, tagger) 覆盖视图")
public class TaggerClipStatusViewRespVO {

    @Schema(description = "Tagger ID", example = "1")
    private Long taggerId;

    @Schema(description = "Tagger 业务唯一码", example = "weather")
    private String taggerCode;

    @Schema(description = "Tagger 显示名", example = "天气标签器")
    private String taggerName;

    @Schema(description = "目标版本（Requirement）", example = "v1.4")
    private String targetVersion;

    // ---------------- A 组 · 达成态（覆盖情况区块） ----------------

    @Schema(description = "已达成版本（Fact，可能为 NULL = 从未成功）", example = "v1.4")
    private String achievedVersion;

    @Schema(description = "已达成版本时间")
    private LocalDateTime achievedAt;

    @Schema(description = "覆盖状态（实时比对，只由达成态算出）")
    private TaggerCoverageStateEnum coverageState;

    // ---------------- B 组 · 尝试态（最近执行区块） ----------------

    @Schema(description = "最近一次尝试的执行状态（Fact，可能为 NULL = 从未发起）", example = "SUCCESS")
    private String attemptStatus;

    @Schema(description = "最近一次尝试的目标版本（Fact，可能为 NULL = 从未发起）", example = "v1.5")
    private String attemptVersion;

    @Schema(description = "尝试进展（只由尝试态算出）")
    private TaggerProgressStateEnum progressState;

    @Schema(description = "最近一次失败的错误码（超时兜底记 TIMEOUT）")
    private String attemptErrorCode;

    @Schema(description = "最近一次平台 run 实例 ID")
    private String attemptRunId;

    @Schema(description = "连续失败次数", example = "0")
    private Integer failCount;

    @Schema(description = "最新态行更新时间")
    private LocalDateTime updatedAt;
}

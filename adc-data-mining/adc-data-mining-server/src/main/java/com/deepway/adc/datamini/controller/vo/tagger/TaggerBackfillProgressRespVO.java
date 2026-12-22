package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 补扫作业进度响应（进度展示 API）。
 * <p>
 * 综合展示任务基本信息、分段扫描进度、缺口处理统计与在途 run 状态，
 * 便于管理端监控作业推进情况。
 */
@Data
@Schema(description = "补扫作业进度响应")
public class TaggerBackfillProgressRespVO {

    // ============ 任务基本信息 ============

    @Schema(description = "作业行 ID", example = "1001")
    private Long taskId;

    @Schema(description = "作业类型：BACKFILL / RETAG / RETRY", example = "BACKFILL")
    private String taskType;

    @Schema(description = "触发模式", example = "MANUAL")
    private String triggerMode;

    @Schema(description = "状态（RUNNING/PAUSED/COMPLETED/COMPLETED_WITH_ERRORS/CLOSED）", example = "RUNNING")
    private String status;

    @Schema(description = "目标 tagger ID", example = "1")
    private Long taggerId;

    @Schema(description = "声明版本", example = "v1.3")
    private String targetVersion;

    @Schema(description = "结束原因（如 VERSION_SUPERSEDED / MANUAL_CLOSED，自然完成为空）")
    private String endReason;

    @Schema(description = "创建时间")
    private LocalDateTime createdAt;

    @Schema(description = "收尾时间")
    private LocalDateTime finishedAt;

    // ============ 分段扫描进度 ============

    @Schema(description = "分段总数")
    private int totalSegments;

    @Schema(description = "已完成分段数")
    private int completedSegments;

    @Schema(description = "分段进度明细")
    private List<SegmentProgress> segments;

    // ============ 缺口处理统计 ============

    @Schema(description = "任务名下当前剩余缺口数（含在途 + 未发起 + 失败保留）")
    private long remainingGapCount;

    @Schema(description = "当前在途 run 数（未结算 run）")
    private long inflightRunCount;

    @Schema(description = "已发起批次总数")
    private int dispatchedBatchCount;

    @Schema(description = "已结算批次数")
    private int settledBatchCount;

    // ============ 进度统计（D-04：取自 history 事实载体，非 gap 当前数/游标估算） ============

    @Schema(description = "累计尝试数（history 行数，含重试的多次尝试）", example = "1200")
    private long cumulativeAttemptCount;

    @Schema(description = "累计成功数（history 中 exec_status=SUCCESS 的行数）", example = "1180")
    private long cumulativeSuccessCount;

    @Schema(description = "累计失败数（history 中 exec_status!=SUCCESS 的行数）", example = "20")
    private long cumulativeFailedCount;

    /** 分段进度视图 */
    @Data
    @Schema(description = "分段扫描进度")
    public static class SegmentProgress {

        @Schema(description = "分段 ID")
        private Long id;

        @Schema(description = "段序号")
        private Integer segmentNo;

        @Schema(description = "扫描键区间起点（含）")
        private Long seqFrom;

        @Schema(description = "扫描键区间终点（含）")
        private Long seqTo;

        @Schema(description = "段内游标断点")
        private Long cursor;

        @Schema(description = "分段状态：PENDING/RUNNING/DONE/FAILED")
        private String status;

        @Schema(description = "扫描进度百分比（0~100，基于游标位置近似估算）", example = "65.5")
        private Double progressPercent;
    }
}

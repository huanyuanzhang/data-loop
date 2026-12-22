package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 补扫作业详情响应（作业行 + 分段列表，D-04 / D-05）。
 */
@Data
@Schema(description = "补扫作业详情响应")
public class TaggerBackfillTaskRespVO {

    @Schema(description = "作业行 ID", example = "1001")
    private Long id;

    @Schema(description = "作业类型：BACKFILL / RETAG / RETRY", example = "BACKFILL")
    private String taskType;

    @Schema(description = "触发模式", example = "MANUAL")
    private String triggerMode;

    @Schema(description = "状态（五态：RUNNING/PAUSED/COMPLETED/COMPLETED_WITH_ERRORS/CLOSED）", example = "RUNNING")
    private String status;

    @Schema(description = "目标 tagger ID", example = "1")
    private Long taggerId;

    @Schema(description = "目标 tagger 名称", example = "车道线")
    private String taggerName;

    @Schema(description = "声明版本（落库不可改）", example = "v1.3")
    private String targetVersion;

    @Schema(description = "单页发起 clip 数", example = "100")
    private Integer batchSize;

    @Schema(description = "回调超时阈值秒", example = "300")
    private Integer dispatchTimeoutSec;

    @Schema(description = "分批节奏子预算（D-08）", example = "50")
    private Integer rateLimit;

    @Schema(description = "结束原因（如 VERSION_SUPERSEDED / MANUAL_CLOSED，自然完成为空）")
    private String endReason;

    @Schema(description = "暂停操作人")
    private String pausedBy;

    @Schema(description = "暂停时间")
    private LocalDateTime pausedAt;

    @Schema(description = "创建人")
    private String createdBy;

    @Schema(description = "创建时间")
    private LocalDateTime createdAt;

    @Schema(description = "收尾时间")
    private LocalDateTime finishedAt;

    @Schema(description = "分段列表（段间串行续跑）")
    private List<Segment> segments;

    /** 补扫分段视图（游标只表位置，不作进度） */
    @Data
    @Schema(description = "补扫分段")
    public static class Segment {

        @Schema(description = "分段 ID", example = "1")
        private Long id;

        @Schema(description = "段序号", example = "1")
        private Integer segmentNo;

        @Schema(description = "扫描键区间起点（含）", example = "0")
        private Long seqFrom;

        @Schema(description = "扫描键区间终点（含）", example = "50000")
        private Long seqTo;

        @Schema(description = "段内游标断点（只表扫描位置）", example = "12000")
        private Long cursor;

        @Schema(description = "分段状态：PENDING/RUNNING/DONE/FAILED", example = "RUNNING")
        private String status;
    }
}

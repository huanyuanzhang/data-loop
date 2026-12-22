package com.deepway.adc.datamini.dal.dataobject;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * 打标任务主表数据对象（PostgreSQL tagging_task，设计文档 §4.5）
 * <p>
 * 一张表、两种行型：REALTIME 攒批实例行（无行型专用字段，攒批阈值 N 即 batch_size，
 * 等待窗口 T 为全局系统参数实时读取）；BACKFILL / RETAG / RETRY 作业行携带
 * tagger_id / target_version / rate_limit 等专用字段。全行型共用五态状态机（D-05）。
 */
@Data
public class TaggerTaggingTaskDO {

    /** 任务 ID（REALTIME 实例行与作业行共用同一张表、同一主键） */
    private Long id;

    /** 行型判别字段：REALTIME / BACKFILL / RETAG / RETRY（§4.5） */
    private String taskType;

    /** 触发模式：EVENT（攒满 N / 超时 T）/ MANUAL（人工手动触发立即发起）/ SCHEDULED（定时调度） */
    private String triggerMode;

    /** 状态（全行型统一五态机 §4.5 / D-05：CREATED / READY / RUNNING / PAUSED / COMPLETED / COMPLETED_WITH_ERRORS / CLOSED） */
    private String status;

    /** 单批 clip 数（REALTIME 行 = 攒批阈值 N；作业行 = 单次发起 clip 数） */
    private Integer batchSize;

    /** 发起后等待回调的超时阈值（创建行时从全局默认落定） */
    private Integer dispatchTimeoutSec;

    /** 作业行目标 tagger（REALTIME 行为 NULL；跨 tagger MANUAL RETRY 行亦为 NULL，§4.5） */
    private Long taggerId;

    /** 作业行声明版本（落库后不可修改、不随 ACTIVE 漂移；REALTIME 行为 NULL，§6 / D-06；跨 tagger MANUAL RETRY 行亦为 NULL，发起以各 tagger 当前 ACTIVE 拼报文） */
    private String targetVersion;

    /** 作业行分批节奏控制（补扫统一入口按请求速率限速的任务子预算，D-08；REALTIME 行不适用） */
    private Integer rateLimit;

    /** 任务结束原因留痕（如 VERSION_SUPERSEDED，D-06；自然完成为空） */
    private String endReason;

    /** 暂停操作人留痕（D-05） */
    private String pausedBy;

    /** 暂停时间留痕（D-05） */
    private LocalDateTime pausedAt;

    private String createdBy;

    private LocalDateTime createdAt;

    private LocalDateTime updatedAt;

    /** 收尾清点时间 */
    private LocalDateTime finishedAt;
}

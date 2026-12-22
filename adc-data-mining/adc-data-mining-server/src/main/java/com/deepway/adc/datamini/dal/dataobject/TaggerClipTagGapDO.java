package com.deepway.adc.datamini.dal.dataobject;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * 缺口明细数据对象（PostgreSQL clip_tag_gap，设计文档 §4.4，派生索引可重建）
 * <p>
 * 一行 = 一个待处理缺口，UK(clip_no, tagger_id)；无行即无缺口，闭环即删行。
 * task_id 单字段承担归属 + 认领互斥 + 失败归集：NULL = 待处理，
 * 认领 = 原子 CAS（UPDATE SET task_id WHERE task_id IS NULL）。
 */
@Data
public class TaggerClipTagGapDO {

    /** 自增主键 */
    private Long id;

    /** 上游业务编号（dm_clip.clip_no） */
    private String clipNo;

    /** tagger */
    private Long taggerId;

    /** 缺口类型（MISSING / STALE / FAILED，可经复核 / 对账修正） */
    private String gapType;

    /** 目标版本（落库后只读、不可覆盖；版本变化新增一行，§5.4 / D-06） */
    private String targetVersion;

    /** 冗余自 clip：来源类型（不回表的范围筛选） */
    private String sourceType;

    /** 冗余自 clip：创建时间 */
    private LocalDateTime clipCreatedAt;

    /** 归属任务 ID（NULL = 待处理）；认领互斥 = task_id IS NULL 的原子 CAS（§4.4） */
    private Long taskId;

    /**
     * 执行权释放时保留的原归属追溯（终态 / 超时结算 / CLOSED 收尾，§5.4）；
     * 对账 / 导入 / 复核一律不覆盖。
     */
    private Long lastTaskId;

//    /**
//     * 超时待重试标记（D-04）：发起后执行超时的项在超时结算时打标，
//     * 供全局定时重试作业扫描无主标记行另起 RETRY 任务（§8.4）；仅超时项打标记。
//     */
//    private Boolean timeoutRetryFlag;

    private LocalDateTime createdAt;

    private LocalDateTime updatedAt;
}

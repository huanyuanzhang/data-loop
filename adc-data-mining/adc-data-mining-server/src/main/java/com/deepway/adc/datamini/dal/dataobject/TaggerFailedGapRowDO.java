package com.deepway.adc.datamini.dal.dataobject;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * FAILED 缺口行视图（gap 主体 join 最新态与归属任务态，人工分页 / 操作守卫复核用）：
 * status 侧 LEFT JOIN（无行 = 无尝试事实，fail_count 视为 0），task 侧 LEFT JOIN（无主行归属任务态为空）。
 */
@Data
public class TaggerFailedGapRowDO {

    /** gap 主键 */
    private Long id;

    /** 上游业务编号（dm_clip.clip_no） */
    private String clipNo;

    /** tagger */
    private Long taggerId;

    /** 缺口类型（FAILED 域固定） */
    private String gapType;

    /** 目标版本（落库后只读） */
    private String targetVersion;

    /** 冗余自 clip：来源类型 */
    private String sourceType;

    /** 冗余自 clip：创建时间 */
    private LocalDateTime clipCreatedAt;

    /** 归属任务 ID（NULL = 无主；挂终态任务 = 滞留待释放） */
    private Long taskId;

    /** 执行权释放时保留的原归属追溯 */
    private Long lastTaskId;

    private LocalDateTime createdAt;

    private LocalDateTime updatedAt;

    /** 连续失败计数（status 行缺失为 null，语义同 0） */
    private Integer failCount;

    /** 最新尝试状态（DISPATCHED = 在途） */
    private String attemptStatus;

    /** 最新尝试错误码 */
    private String attemptErrorCode;

    /** 归属任务状态（无主行为 null） */
    private String taskStatus;

    /** 归属任务行型（无主行为 null） */
    private String taskType;
}

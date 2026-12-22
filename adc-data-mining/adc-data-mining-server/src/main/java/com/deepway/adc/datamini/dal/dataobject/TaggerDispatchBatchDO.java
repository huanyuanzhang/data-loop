package com.deepway.adc.datamini.dal.dataobject;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * 发起批次数据对象（PostgreSQL dispatch_batch，设计文档 §4.5）
 * <p>
 * 一行 = 一次发起动作；幂等键防重复提交（重复提交同一批次不产生重复 run）。
 */
@Data
public class TaggerDispatchBatchDO {

    /** 自增主键 */
    private Long id;

    /** 归属任务（tagging_task.id） */
    private Long sourceTaskId;

    /** 本批 clip 数 */
    private Integer clipCount;

    /** clip 清单存放引用（P0 存 JSON 文本；对象存储留给后续 §13 #16） */
    private String clipNoRef;

    /** 触发类型（冗余自任务行，便于批次级独立查询） */
    private String triggerType;

    /** 触发模式（冗余自任务行） */
    private String triggerMode;

    /** 状态：BUILDING / DISPATCHED / FAILED / SETTLED */
    private String status;

    /** 发起阶段：PREPARED / SENDING / ACCEPTED / FAILED / UNKNOWN */
    private String dispatchState;

    private LocalDateTime dispatchStartedAt;

    /** 发起异常原因（不伪造平台 run 或 history） */
    private String dispatchError;

    /** 幂等键（task_id+触发窗口+序号 的确定性哈希），重复提交不产生重复 run */
    private String idempotencyKey;

    private LocalDateTime createdAt;

    private LocalDateTime updatedAt;
}

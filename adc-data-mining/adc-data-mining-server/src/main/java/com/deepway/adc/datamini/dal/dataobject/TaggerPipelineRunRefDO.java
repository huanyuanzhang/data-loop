package com.deepway.adc.datamini.dal.dataobject;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * 流水线 run 跟踪记录数据对象（PostgreSQL pipeline_run_ref，设计文档 §4.5）
 * <p>
 * batch : run = 1 : N；每条记录对应平台侧一个实际的 run 实例。
 */
@Data
public class TaggerPipelineRunRefDO {

    /** 自增主键 */
    private Long id;

    /** 归属发起批次（dispatch_batch.id） */
    private Long batchId;

    /** 流水线 ID */
    private String pipelineId;

    /** 平台 run 实例 ID */
    private String pipelineRunId;

    /** 本次 run 涉及的 tagger_code 清单（发起时点组内去重，逗号分隔，留证） */
    private String taggerCodes;

    /** 声明的各 tagger 版本 JSON（供 §6 防线②核对） */
    private String declaredVersions;

    /** 预期入账结果总数 = Σ(tagger 任务项 clip 数)（settle 收齐判定：history 行数 ≥ 该值即收齐） */
    private Integer clipCount;

    /** 触发类型（冗余自任务行，便于 run 级独立查询） */
    private String triggerType;

    /** 触发模式（冗余自任务行） */
    private String triggerMode;

    /** run 状态：发起成功即 SUCCESS（发起结果语义），超时兜底置 TIMEOUT */
    private String runStatus;

    /** 发起时间 */
    private LocalDateTime startedAt;

    /** 终态时间 */
    private LocalDateTime finishedAt;

    /** 收到回调时间 */
    private LocalDateTime callbackReceivedAt;

    /** 结算状态：PENDING / SETTLED（本 run 全部 clip 回调收齐并完成入账/消解处理） */
    private String settleStatus;

    private LocalDateTime createdAt;

    private LocalDateTime updatedAt;
}

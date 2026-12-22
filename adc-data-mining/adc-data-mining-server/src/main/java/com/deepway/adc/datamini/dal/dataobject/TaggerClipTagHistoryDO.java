package com.deepway.adc.datamini.dal.dataobject;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * 打标账本历史数据对象（PostgreSQL clip_tag_history，设计文档 §4.3，append-only 真相源）
 * <p>
 * 一行 = 一次打标执行的入账结果；同一 (clip, tagger) 可有多行，history 永远照实追加。
 */
@Data
public class TaggerClipTagHistoryDO {

    /** 自增主键 */
    private Long id;

    /** 上游业务编号（dm_clip.clip_no） */
    private String clipNo;

    /** tagger */
    private Long taggerId;

    /** 声明执行的版本 */
    private String taggerVersion;

    /** 流水线 ID */
    private String pipelineId;

    /** 平台回调回传的 tagger_code（results[].tagger = 发起报文 taggers[].taggerKey，留证） */
    private String taggerCode;

    /** 平台 run 实例 ID */
    private String pipelineRunId;

    /** 任务实际运行的代码版本（回调携带，§6 防线②核对对象） */
    private String actualCodeVersion;

    /** 触发类型（取值定义见 §4.5 tagging_task 触发维度） */
    private String triggerType;

    /** 触发模式 */
    private String triggerMode;

    /** 发起批次 */
    private Long batchId;

    /** 归属任务（REALTIME 实例行 / 作业行，长期追溯） */
    private Long sourceTaskId;

    /** 执行状态（§3.4 A） */
    private String execStatus;

    /** 失败原因分类（§3.4） */
    private String errorCode;

    /** 失败详情 */
    private String errorMessage;

    /** 发起时间 */
    private LocalDateTime dispatchedAt;

    /** 开始执行时间 */
    private LocalDateTime startedAt;

    /** 结束时间 */
    private LocalDateTime finishedAt;

    /** 全链路耗时（毫秒） */
    private Long durationMs;

    /** 入账时间 */
    private LocalDateTime createdAt;
}

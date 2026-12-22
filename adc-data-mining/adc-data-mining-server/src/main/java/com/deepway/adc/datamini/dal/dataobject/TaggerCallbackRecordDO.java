package com.deepway.adc.datamini.dal.dataobject;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * 平台打标回调到达记录数据对象（PostgreSQL tagger_callback_record，
 * 设计文档 doc/tagger-error-notice-design.md，append-only 全量事实）
 * <p>
 * 一行 = 一次回调到达的一个 (run, clip, tagger) 结果；不做入账过滤
 * （失败 / 未登记 tagger / 手动 run 一律记录），与账本 history 口径互补。
 */
@Data
public class TaggerCallbackRecordDO {

    /** 自增主键 */
    private Long id;

    /** 流水线 ID */
    private String pipelineId;

    /** 平台 run 实例 ID（instance_code） */
    private String pipelineRunId;

    /** 上游业务编号（dm_clip.clip_no） */
    private String clipNo;

    /** results[].tagger 原样；无 results 无 inputs 兜底为 ''（唯一键哨兵值） */
    private String taggerCode;

    /** 已登记 tagger 的 ID（到达时点定位）；未登记为 NULL */
    private Long taggerId;

    /** 平台原始 status 原样留证 */
    private String resultStatus;

    /** 归一执行状态：SUCCESS / FAILED（fail-closed；EMPTY_SESSION 视同成功，同消费侧口径） */
    private String execStatus;

    /** 失败原因归一分类（resolveErrorCode）；成功为 NULL（EMPTY_SESSION 视同成功仍留码留证） */
    private String errorCode;

    /** 失败详情原文（截断 1024 留证） */
    private String errorMessage;

    /** results[].tagger_version 实际运行版本原样 */
    private String actualVersion;

    /** 到达记录时间 */
    private LocalDateTime createdAt;
}

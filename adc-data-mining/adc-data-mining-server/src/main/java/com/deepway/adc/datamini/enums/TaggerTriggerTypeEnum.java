package com.deepway.adc.datamini.enums;

/**
 * 触发类型 trigger_type（设计文档 §4.5 tagging_task 触发维度）：为什么打（缺口性质）。
 * <p>
 * P0 仅使用 REALTIME；BACKFILL / RETAG / RETRY 作业行留给 P2。
 */
public enum TaggerTriggerTypeEnum {
    /** 实时打标（攒批实例行） */
    REALTIME,
    /** 补漏（P2） */
    BACKFILL,
    /** 版本重跑（P2） */
    RETAG,
    /** 人工批量重试失败缺口（P2） */
    RETRY
}

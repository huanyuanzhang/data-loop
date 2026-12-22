package com.deepway.adc.datamini.enums;

/**
 * 缺口类型 gap_type（设计文档 §4.4，D-06）
 * <p>
 * MISSING / STALE / FAILED 均为覆盖相关派生字段，可经复核 / 对账修正；
 * 目标版本 target_version 落库后只读，版本变化以新增一行表达（§5.4）。
 */
public enum TaggerGapTypeEnum {
    /** 从未打过（achieved 为空） */
    MISSING,
    /** 打过但版本落后于目标版本（achieved 非空且低于目标版本） */
    STALE,
    /** 打过但失败（真实执行失败；本轮不自动重试，随任务终态释放执行权） */
    FAILED
}

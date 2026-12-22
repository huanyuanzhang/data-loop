package com.deepway.adc.datamini.enums;

/**
 * 生命周期状态枚举
 */
public enum LifecycleStatusEnum {
    /** 在用 */
    ACTIVE,
    /** 归档（Artifact 可清理、元数据保留） */
    ARCHIVED,
    /** 被新 Clip 替代 */
    DEPRECATED
}

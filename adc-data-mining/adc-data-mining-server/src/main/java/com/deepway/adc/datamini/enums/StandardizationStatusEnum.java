package com.deepway.adc.datamini.enums;

/**
 * 处理状态枚举（替代原 StandardizationStatusEnum）
 */
public enum StandardizationStatusEnum {
    /** 切分完成 */
    SEGMENTED,
    /** 标准化中 */
    STANDARDIZING,
    /** 标准化完成 */
    STANDARDIZED,
    /** 失败 */
    FAILED
}

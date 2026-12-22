package com.deepway.adc.datamini.enums;

/**
 * 处理状态枚举（替代原 StandardizationStatusEnum）
 */
public enum ProcessStatusEnum {
    /** 切分完成 */
    SEGMENTED,
    /** 标准化中 */
    STANDARDIZING,
    /** 标准化完成 */
    STANDARDIZED,
    /**
     * 标准化失败
     */
    STANDARDIZE_FAILED,
    /** 失败 */
    FAILED
}

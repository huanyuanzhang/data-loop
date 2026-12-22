package com.deepway.adc.data.management.enums.clip;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * Clip处理状态枚举
 */
@Getter
@AllArgsConstructor
public enum ClipProcessStatusEnum {

    SEGMENTED("SEGMENTED", "已切分"),
    STANDARDIZING("STANDARDIZING", "标准化中"),
    STANDARDIZED("STANDARDIZED", "已标准化"),
    STANDARDIZE_FAILED("STANDARDIZE_FAILED", "标准化失败"),
    FAILED("FAILED", "失败");

    private final String status;

    private final String desc;

}

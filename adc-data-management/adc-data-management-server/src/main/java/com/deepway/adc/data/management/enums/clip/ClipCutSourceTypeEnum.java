package com.deepway.adc.data.management.enums.clip;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * Clip数据来源类型枚举
 */
@Getter
@AllArgsConstructor
public enum ClipCutSourceTypeEnum {

    RAW_DATA("raw", "原始数据"),
    SLICE_DATA("slice", "切片数据");

    private final String type;

    private final String desc;

}

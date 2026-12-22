package com.deepway.adc.data.management.enums.dataset;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 数据集条目类型枚举
 */
@Getter
@AllArgsConstructor
public enum DatasetItemTypeEnum {

    CLIP("CLIP", "clip片段"),
    SLICE_DATA("SLICE", "切片数据");

    private final String type;

    private final String desc;

}

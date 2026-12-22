package com.deepway.adc.data.management.enums.dataset;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 数据集类型枚举
 */
@Getter
@AllArgsConstructor
public enum DatasetTypeEnum {

    CLIP("CLIP", "clip数据"),
    SLICE("SLICE", "切片数据");

    private final String type;

    private final String desc;

}

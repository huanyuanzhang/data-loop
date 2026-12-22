package com.deepway.adc.data.management.enums.viz;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 可视化数据转换状态枚举
 */
@Getter
@AllArgsConstructor
public enum VizSourceTypeEnum {

    SLICE("slice", "切片数据"),
    TRIGGER("trigger", "trigger数据");

    /**
     * 状态值
     */
    private final String type;

    /**
     * 状态描述
     */
    private final String desc;

}

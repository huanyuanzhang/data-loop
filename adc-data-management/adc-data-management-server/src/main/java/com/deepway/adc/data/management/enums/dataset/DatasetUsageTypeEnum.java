package com.deepway.adc.data.management.enums.dataset;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 数据集使用类型枚举
 */
@Getter
@AllArgsConstructor
public enum DatasetUsageTypeEnum {

    GENERAL("GENERAL", "通用"),
    ANNOTATION("ANNOTATION", "送标"),
    GT("GT", "GT 数据集池"),
    TRAINING("TRAINING", "训练"),
    EVALUATION("EVALUATION", "评测"),
    SIMULATION("SIMULATION", "仿真");

    private final String type;

    private final String desc;

}

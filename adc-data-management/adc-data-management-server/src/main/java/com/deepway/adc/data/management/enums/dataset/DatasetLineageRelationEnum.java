package com.deepway.adc.data.management.enums.dataset;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 数据集血缘关系类型枚举
 */
@Getter
@AllArgsConstructor
public enum DatasetLineageRelationEnum {

    ANNOTATED("ANNOTATED", "标注（GT 数据集池 ← 送标数据集）"),
    SPLIT("SPLIT", "划分（TRAINING/EVALUATION ← GT 数据集池）");

    private final String type;

    private final String desc;

}

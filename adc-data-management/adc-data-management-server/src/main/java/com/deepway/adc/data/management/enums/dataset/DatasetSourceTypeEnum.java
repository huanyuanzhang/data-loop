package com.deepway.adc.data.management.enums.dataset;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 数据集来源类型枚举
 */
@Getter
@AllArgsConstructor
public enum DatasetSourceTypeEnum {

    MINING("MINING", "挖掘"),
    MANUAL("MANUAL", "手动"),
    COLLECTION("COLLECTION", "采集"),
    IMPORT("IMPORT", "导入"),
    DERIVED("DERIVED", "派生");

    private final String type;

    private final String desc;

}

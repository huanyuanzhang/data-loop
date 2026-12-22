package com.deepway.adc.data.management.enums.dataset;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 数据集资产文件类型枚举
 */
@Getter
@AllArgsConstructor
public enum DatasetAssetTypeEnum {

    MANIFEST("manifest.json"),
    ITEMS("items.jsonl"),
    STATISTICS("statistics.json");

    private final String fileName;

}

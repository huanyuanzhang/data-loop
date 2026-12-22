package com.deepway.adc.data.management.enums.dataset;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 数据集可见性枚举
 */
@Getter
@AllArgsConstructor
public enum DatasetVisibilityEnum {

    PRIVATE("PRIVATE", "私有"),
    TENANT("TENANT", "租户可见"),
    PUBLIC("PUBLIC", "公开");

    private final String visibility;

    private final String desc;

}

package com.deepway.adc.data.management.enums.dataset;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 数据集版本状态枚举
 */
@Getter
@AllArgsConstructor
public enum DatasetVersionStatusEnum {

    BUILDING("BUILDING", "草稿"),
    RELEASED("RELEASED", "已发布"),
    DEPRECATED("DEPRECATED", "已弃用");

    private final String status;

    private final String desc;

}

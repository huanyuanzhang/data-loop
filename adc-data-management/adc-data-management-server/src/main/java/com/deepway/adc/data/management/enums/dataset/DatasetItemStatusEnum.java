package com.deepway.adc.data.management.enums.dataset;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 数据集条目状态枚举
 */
@Getter
@AllArgsConstructor
public enum DatasetItemStatusEnum {

    AVAILABLE("AVAILABLE", "可用"),
    EXPIRED("EXPIRED", "已过期");

    private final String status;

    private final String desc;

}

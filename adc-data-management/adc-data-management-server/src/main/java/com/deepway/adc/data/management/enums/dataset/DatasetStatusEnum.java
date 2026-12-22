package com.deepway.adc.data.management.enums.dataset;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 数据集状态枚举
 */
@Getter
@AllArgsConstructor
public enum DatasetStatusEnum {

    ACTIVE("ACTIVE", "活跃"),
    LOCKED("LOCKED", "已冻结"),
    ARCHIVED("ARCHIVED", "已归档");

    private final String status;

    private final String desc;

    /**
     * 只读状态：冻结 / 归档后不允许新建版本、同步挖掘、加入/移除条目
     */
    public static boolean isReadOnly(String status) {
        return LOCKED.status.equalsIgnoreCase(status) || ARCHIVED.status.equalsIgnoreCase(status);
    }

}

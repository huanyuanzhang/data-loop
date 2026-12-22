package com.deepway.adc.data.management.enums.dataset;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 跨云同步任务状态枚举（严格两态之外的中间态仅任务持有；副本只看终态结果）
 */
@Getter
@AllArgsConstructor
public enum DatasetSyncTaskStatusEnum {

    SCANNING("SCANNING", "筛选中"),
    COPYING("COPYING", "同步中"),
    SUCCEEDED("SUCCEEDED", "成功"),
    FAILED("FAILED", "失败"),
    CANCELLED("CANCELLED", "已取消");

    private final String status;

    private final String desc;

    public boolean isActive() {
        return this == SCANNING || this == COPYING;
    }
}

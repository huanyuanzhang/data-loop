package com.deepway.adc.data.management.enums.dataset;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 跨云同步 Clip 明细状态枚举。
 * PENDING / CANCELLED 由平台写入；流水线只上报 SUCCEEDED / FAILED / SKIPPED。
 */
@Getter
@AllArgsConstructor
public enum DatasetSyncClipStatusEnum {

    PENDING("PENDING", "待同步"),
    SKIPPED("SKIPPED", "已跳过"),
    SUCCEEDED("SUCCEEDED", "成功"),
    FAILED("FAILED", "失败"),
    CANCELLED("CANCELLED", "已取消");

    private final String status;

    private final String desc;

    public boolean isTerminal() {
        return this != PENDING;
    }
}

package com.deepway.adc.data.management.enums.clip;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * Clip生命周期状态枚举
 */
@Getter
@AllArgsConstructor
public enum ClipLifecycleStatusEnum {

    ACTIVE("ACTIVE", "活跃"),
    ARCHIVED("ARCHIVED", "已归档"),
    DEPRECATED("DEPRECATED", "已弃用");

    private final String status;

    private final String desc;

}

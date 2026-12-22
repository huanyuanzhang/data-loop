package com.deepway.adc.data.management.enums.clip;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * Clip质量状态枚举
 */
@Getter
@AllArgsConstructor
public enum ClipQualityStatusEnum {

    UNKNOWN("UNKNOWN", "未知"),
    QUALITY_CHECKING("QUALITY_CHECKING", "质检中"),
    PASS("PASS", "通过"),
    WARNING("WARNING", "警告"),
    FAIL("FAIL", "失败");

    private final String status;

    private final String desc;

}

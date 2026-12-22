package com.deepway.adc.data.management.enums.clip;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 产物状态枚举
 */
@Getter
@AllArgsConstructor
public enum ArtifactStatusEnum {

    AVAILABLE("AVAILABLE", "可用"),
    EXPIRED("EXPIRED", "已过期"),
    CORRUPTED("CORRUPTED", "已损坏"),
    DEPRECATED("DEPRECATED", "已弃用");

    private final String status;

    private final String desc;

}

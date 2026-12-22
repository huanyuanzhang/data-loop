package com.deepway.adc.datamini.enums;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 产物拷贝状态枚举（dm_artifact.status）。
 * <p>
 * GT 产物由标注平台异步拷贝，仅 AVAILABLE（拷贝完成）的产物 storage_uri 才可对外提供。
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

package com.deepway.adc.data.management.enums.dataset;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 数据集版本预热状态枚举（仿真平台预热任务状态）
 */
@Getter
@AllArgsConstructor
public enum DatasetVersionPreheatStatusEnum {

    NOT_PREHEATED("NOT_PREHEATED", "未预热"),
    NOT_REQUIRED("NOT_REQUIRED", "无需预热"),
    PENDING("PENDING", "等待预热"),
    RUNNING("RUNNING", "预热中"),
    SUCCEEDED("SUCCEEDED", "预热成功"),
    PARTIAL("PARTIAL", "部分成功"),
    FAILED("FAILED", "预热失败"),
    CANCELLED("CANCELLED", "已取消");

    private final String status;

    private final String desc;

}

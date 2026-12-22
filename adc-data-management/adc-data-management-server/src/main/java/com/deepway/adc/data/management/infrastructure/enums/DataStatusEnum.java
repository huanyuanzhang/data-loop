package com.deepway.adc.data.management.infrastructure.enums;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 任务事件表数据状态。
 */
@AllArgsConstructor
@Getter
public enum DataStatusEnum {

    PENDING_DATA(1, "等待数据"),
    ASSOCIATING(2, "数据关联中"),
    ASSOCIATION_COMPLETED(3, "关联完成");

    private final int value;
    private final String desc;
}

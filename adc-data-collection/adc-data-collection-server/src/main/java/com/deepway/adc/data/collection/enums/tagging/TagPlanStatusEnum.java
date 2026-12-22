package com.deepway.adc.data.collection.enums.tagging;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 打标计划状态。
 */
@Getter
@AllArgsConstructor
public enum TagPlanStatusEnum {

    /** 进行中，创建即为此状态。 */
    RUNNING(2, "进行中"),
    /** 已关闭，运营手动关闭后不可再建作业。 */
    CLOSED(5, "已关闭");

    private final Integer code;
    private final String name;
}

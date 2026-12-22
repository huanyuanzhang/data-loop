package com.deepway.adc.data.collection.enums.tagging;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 打标作业状态。
 */
@Getter
@AllArgsConstructor
public enum TagTaskStatusEnum {

    /** 进行中，可继续打点。 */
    RUNNING(1, "进行中"),
    /** 已提交，打标链接不可用。 */
    SUBMITTED(2, "已提交"),
    /** 已作废，链接失效。 */
    INVALID(3, "已作废");

    private final Integer code;
    private final String name;
}

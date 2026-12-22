package com.deepway.adc.data.collection.enums.tagging;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 人员访问码状态。
 */
@Getter
@AllArgsConstructor
public enum TagAccessCodeStatusEnum {

    /** 生效中。 */
    EFFECTIVE(1, "生效中"),
    /** 已过期，系统标记。 */
    EXPIRED(2, "已过期"),
    /** 已停用，运营手动。 */
    DISABLED(3, "已停用");

    private final Integer code;
    private final String name;
}

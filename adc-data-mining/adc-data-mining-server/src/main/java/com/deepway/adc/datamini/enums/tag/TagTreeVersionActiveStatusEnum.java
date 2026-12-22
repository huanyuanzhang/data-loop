package com.deepway.adc.datamini.enums.tag;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 标签树版本是否为当前上线版本。
 */
@Getter
@AllArgsConstructor
public enum TagTreeVersionActiveStatusEnum {

    /** 非当前上线版本。 */
    INACTIVE(0, "否"),
    /** 当前上线版本。 */
    ACTIVE(1, "是");

    private final Integer code;
    private final String name;
}

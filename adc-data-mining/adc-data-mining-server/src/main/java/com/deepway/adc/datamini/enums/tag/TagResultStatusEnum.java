package com.deepway.adc.datamini.enums.tag;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 实体标签结果状态。
 */
@Getter
@AllArgsConstructor
public enum TagResultStatusEnum {

    /** 当前有效。 */
    VALID(1, "有效");

    private final Integer code;
    private final String name;
}

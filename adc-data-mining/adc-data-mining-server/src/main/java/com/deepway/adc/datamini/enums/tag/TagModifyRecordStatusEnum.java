package com.deepway.adc.datamini.enums.tag;

import lombok.AllArgsConstructor;
import lombok.Getter;

import java.util.Arrays;

/**
 * 标签修改记录状态（四态）。
 */
@Getter
@AllArgsConstructor
public enum TagModifyRecordStatusEnum {

    /** 已提交待确认。 */
    SUBMITTED(1, "待确认"),
    /** 已确认生效（终态）。 */
    CONFIRMED(2, "已生效"),
    /** 已撤销（终态）。 */
    CANCELLED(3, "已撤销"),
    /** 已废弃：被同目标更晚提交的在途记录覆盖（终态）。 */
    SUPERSEDED(4, "已废弃");

    private final Integer code;
    private final String name;

    /** 判断记录状态编码是否合法。 */
    public static boolean isValid(Integer recordStatus) {
        return Arrays.stream(values()).anyMatch(status -> status.code.equals(recordStatus));
    }
}

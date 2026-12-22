package com.deepway.adc.data.collection.enums.tagging;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 打标记录状态。状态变更不触发 CLIP 匹配。
 */
@Getter
@AllArgsConstructor
public enum TagRecordStatusEnum {

    /** 待筛选，不参与匹配。 */
    PENDING(1, "待筛选"),
    /** 已筛选，参与匹配。 */
    CONFIRMED(2, "已筛选"),
    /** 已作废。 */
    INVALID(3, "已作废");

    private final Integer code;
    private final String name;
}

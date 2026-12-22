package com.deepway.adc.datamini.enums.tag;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 标签目录和标签定义的启用状态。
 */
@Getter
@AllArgsConstructor
public enum TagEnableStatusEnum {

    /** 可用于打标。 */
    ENABLED(1, "启用"),
    /** 已下线，不可用于新增标签结果。 */
    OFFLINE(2, "下线");

    private final Integer code;
    private final String name;

    /**
     * 判断状态值是否属于标签启用状态集合。
     */
    public static boolean isValid(Integer tagEnableStatus) {
        return ENABLED.code.equals(tagEnableStatus) || OFFLINE.code.equals(tagEnableStatus);
    }
}

package com.deepway.adc.datamini.enums;

import lombok.AllArgsConstructor;
import lombok.Getter;

import java.util.Arrays;

/**
 * 快捷查询条件可见范围。
 * <p>
 * mining_quick_condition.visibility 是 VARCHAR，值域就是本枚举的 value
 * （同 MiningTaskStatusEnum 的字符串枚举口径）。
 */
@Getter
@AllArgsConstructor
public enum QuickConditionVisibilityEnum {

    /** 仅创建者自己可见。 */
    USER("USER", "仅自己可见"),

    /** 所有登录用户可见。 */
    SHARED("SHARED", "共享可见");

    private final String value;
    private final String description;

    /**
     * 判断给定字符串是否落在本枚举的值域内。
     *
     * @param value 外部传入的可见范围串
     * @return 合法返回 true
     */
    public static boolean isValid(String value) {
        return Arrays.stream(values()).anyMatch(item -> item.getValue().equals(value));
    }
}
package com.deepway.adc.datamini.enums.tag;

import lombok.AllArgsConstructor;
import lombok.Getter;

import java.util.Arrays;

/**
 * 标签值支持的数据类型。
 */
@Getter
@AllArgsConstructor
public enum TagValueTypeEnum {

    /** 布尔值。 */
    BOOL("BOOL", "布尔值"),
    /** 枚举值。 */
    ENUM("ENUM", "枚举值"),
    /** 数值。 */
    NUMBER("NUMBER", "数值"),
    /** 字符串。 */
    STRING("STRING", "字符串"),
    /** JSON 结构化数据。 */
    JSON("JSON", "JSON");

    private final String code;
    private final String name;

    /**
     * 判断类型编码是否为系统支持的标签值类型。
     */
    public static boolean isValid(String tagValueType) {
        return Arrays.stream(values())
                .anyMatch(tagValueTypeEnum -> tagValueTypeEnum.code.equals(tagValueType));
    }
}

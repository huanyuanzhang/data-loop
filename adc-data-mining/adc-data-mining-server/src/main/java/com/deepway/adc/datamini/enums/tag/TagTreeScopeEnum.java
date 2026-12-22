package com.deepway.adc.datamini.enums.tag;

import lombok.AllArgsConstructor;
import lombok.Getter;

import java.util.Arrays;

/**
 * 标签树查询范围。
 */
@Getter
@AllArgsConstructor
public enum TagTreeScopeEnum {

    /** 当前尚未发布的变更版本。 */
    CURRENT_CHANGE("CURRENT_CHANGE", "当前变更"),
    /** 当前上线版本，目录和标签直接查询发布表。 */
    ACTIVE("ACTIVE", "当前上线"),
    /** 指定历史版本。 */
    VERSION("VERSION", "指定版本");

    private final String code;
    private final String name;

    /** 根据接口范围编码解析枚举，无法识别时返回空并由 Service 转换为业务异常。 */
    public static TagTreeScopeEnum valueOfScope(String tagTreeScope) {
        return Arrays.stream(values())
                .filter(tagTreeScopeEnum -> tagTreeScopeEnum.code.equals(tagTreeScope))
                .findFirst().orElse(null);
    }
}

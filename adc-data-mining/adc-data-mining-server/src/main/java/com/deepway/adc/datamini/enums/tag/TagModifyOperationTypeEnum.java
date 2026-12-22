package com.deepway.adc.datamini.enums.tag;

import lombok.AllArgsConstructor;
import lombok.Getter;

import java.util.Arrays;

/**
 * 标签修改记录操作类型。
 */
@Getter
@AllArgsConstructor
public enum TagModifyOperationTypeEnum {

    /** 新增标签。 */
    CREATE(1, "新增"),
    /** 修改标签。 */
    UPDATE(2, "修改"),
    /** 删除标签。 */
    DELETE(3, "删除");

    private final Integer code;
    private final String name;

    /** 判断操作类型编码是否合法。 */
    public static boolean isValid(Integer operationType) {
        return Arrays.stream(values()).anyMatch(type -> type.code.equals(operationType));
    }
}

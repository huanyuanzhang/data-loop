package com.deepway.adc.datamini.enums.tag;

import lombok.AllArgsConstructor;
import lombok.Getter;

import java.util.Arrays;

/**
 * 标签目录和标签定义的保存模式。
 */
@Getter
@AllArgsConstructor
public enum TagSaveModeEnum {

    /** 新增，业务编码在当前变更版本中必须不存在。 */
    CREATE("CREATE", "新增"),
    /** 修改，业务编码在当前变更版本中必须存在。 */
    UPDATE("UPDATE", "修改");

    private final String code;
    private final String name;

    /**
     * 根据接口编码解析保存模式，无法识别时返回空并由 Service 转换为业务异常。
     */
    public static TagSaveModeEnum valueOfCode(String saveModeCode) {
        return Arrays.stream(values())
                .filter(tagSaveModeEnum -> tagSaveModeEnum.code.equals(saveModeCode))
                .findFirst().orElse(null);
    }
}

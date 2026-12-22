package com.deepway.adc.datamini.enums.tag;

import lombok.AllArgsConstructor;
import lombok.Getter;

import java.util.Arrays;

/**
 * 标签结果游标翻页方向。
 */
@Getter
@AllArgsConstructor
public enum TagResultPageDirectionEnum {

    /** 向更旧方向翻，取游标行之后的下一页。 */
    NEXT("NEXT", "下一页"),
    /** 向更新方向翻，取游标行之前的上一页。 */
    PREV("PREV", "上一页");

    private final String code;
    private final String name;

    /**
     * 根据前端方向码解析枚举；未传或无法识别时按下一页处理，首页与下一页同向。
     */
    public static TagResultPageDirectionEnum valueOfDirection(String direction) {
        return Arrays.stream(values())
                .filter(directionEnum -> directionEnum.code.equals(direction))
                .findFirst().orElse(NEXT);
    }
}

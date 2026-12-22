package com.deepway.adc.system.enums.open;

import lombok.AllArgsConstructor;
import lombok.Getter;

import java.util.Arrays;

/**
 * 外网是否展示：控制已发布 API 是否出现在外网公开目录里。
 * 仅作用于门户/网关的「目录展示」查询，不影响鉴权路由——设为不展示的 API 仍可被网关正常转发调用，
 * 用于打标台这类「只给特定外部人员用、不在公开目录露出」的接口。
 */
@Getter
@AllArgsConstructor
public enum ExternalVisibleEnum {

    VISIBLE(1, "外网展示，出现在公开 API 目录"),
    HIDDEN(2, "外网不展示，但网关仍可转发调用");

    private final Integer value;
    private final String description;

    public static ExternalVisibleEnum parse(Integer value) {
        return Arrays.stream(values())
                .filter(item -> item.value.equals(value))
                .findFirst()
                .orElse(null);
    }

}

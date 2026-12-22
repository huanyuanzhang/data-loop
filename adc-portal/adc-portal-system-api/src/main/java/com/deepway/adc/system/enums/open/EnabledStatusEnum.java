package com.deepway.adc.system.enums.open;

import lombok.AllArgsConstructor;
import lombok.Getter;

import java.util.Arrays;

/**
 * 启用状态：应用与服务组共用。
 * 主数据不允许删除，下线即置为禁用，因此状态从 1 起编号，不使用 0/1 布尔语义
 */
@Getter
@AllArgsConstructor
public enum EnabledStatusEnum {

    ENABLED(1, "启用"),
    DISABLED(2, "禁用");

    private final Integer value;
    private final String description;

    public static EnabledStatusEnum parse(Integer value) {
        return Arrays.stream(values())
                .filter(item -> item.value.equals(value))
                .findFirst()
                .orElse(null);
    }

}

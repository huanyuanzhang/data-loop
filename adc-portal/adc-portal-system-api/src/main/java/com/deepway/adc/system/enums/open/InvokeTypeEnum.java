package com.deepway.adc.system.enums.open;

import lombok.AllArgsConstructor;
import lombok.Getter;

import java.util.Arrays;

/**
 * API 后端调用类型
 */
@Getter
@AllArgsConstructor
public enum InvokeTypeEnum {

    HTTP("HTTP", "HTTP 调用，直连后端地址"),
    FEIGN("FEIGN", "Feign 服务，按 Nacos 服务名做服务发现");

    private final String type;
    private final String description;

    public static InvokeTypeEnum parse(String type) {
        return Arrays.stream(values())
                .filter(value -> value.type.equalsIgnoreCase(type))
                .findFirst()
                .orElse(null);
    }

}

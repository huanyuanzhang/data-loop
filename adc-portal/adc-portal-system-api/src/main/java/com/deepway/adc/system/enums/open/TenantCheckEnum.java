package com.deepway.adc.system.enums.open;

import lombok.AllArgsConstructor;
import lombok.Getter;

import java.util.Arrays;

/**
 * 租户校验：标识 API 调用是否需要租户上下文。
 * 需要租户时校验 tenant-id 授权关系并透传给后端服务，无需租户时为全局公开 API
 */
@Getter
@AllArgsConstructor
public enum TenantCheckEnum {

    REQUIRED(1, "需要租户，校验授权并透传 tenant-id"),
    NOT_REQUIRED(2, "无需租户，全局公开");

    private final Integer value;
    private final String description;

    public static TenantCheckEnum parse(Integer value) {
        return Arrays.stream(values())
                .filter(item -> item.value.equals(value))
                .findFirst()
                .orElse(null);
    }

}

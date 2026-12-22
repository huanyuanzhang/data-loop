package com.deepway.adc.data.management.enums.layout;

import lombok.Getter;

@Getter
public enum LayoutConfigTypeEnum {

    SYSTEM("SYSTEM", "官方默认配置", 3),
    PERSONAL("PERSONAL", "个人默认配置", 1),
    PRESET("PRESET", "命名预设配置", 2),
    BAG("BAG", "Bag级覆盖配置", 0);

    private final String type;
    private final String desc;
    private final int priority;

    LayoutConfigTypeEnum(String type, String desc, int priority) {
        this.type = type;
        this.desc = desc;
        this.priority = priority;
    }

    public static LayoutConfigTypeEnum fromType(String type) {
        for (LayoutConfigTypeEnum e : values()) {
            if (e.type.equals(type)) {
                return e;
            }
        }
        throw new IllegalArgumentException("不支持的配置类型: " + type);
    }
}

package com.deepway.adc.data.management.service.datajob.enums;

/**
 * 作业场景类型枚举
 * 1、时间切片 2、规则切片 3、埋点切片
 */
public enum SceneType {

    Compatible_SLICE(0, "兼容历史切片场景"),
    TIME_SLICE(1, "时间切片"),
    RULE_SLICE(2, "规则切片"),
    POINT_SLICE(3, "埋点切片");

    private final int code;
    private final String desc;

    SceneType(int code, String desc) {
        this.code = code;
        this.desc = desc;
    }

    public int getCode() {
        return code;
    }

    public String getDesc() {
        return desc;
    }

    public static SceneType fromCode(int code) {
        for (SceneType type : SceneType.values()) {
            if (type.code == code) {
                return type;
            }
        }
        return null;
    }
}

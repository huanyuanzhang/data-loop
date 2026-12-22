package com.deepway.adc.data.management.service.datajob.enums;

/**
 * 作业类型枚举 - sceneType子分类
 */
public enum JobType {
    TIME_SLICE(71, 1, "时间切片"),
    RULE_SLICE(72, 2, "规则切片"),
    POINT_SLICE(72, 3, "埋点切片");

    private final int code;
    private final int sceneType;
    private final String desc;

    JobType(int code, int sceneType, String desc) {
        this.code = code;
        this.sceneType = sceneType;
        this.desc = desc;
    }

    public int getCode() { return code; }
    public int getSceneType() { return sceneType; }
    public String getDesc() { return desc; }

    public static JobType fromCode(int code) {
        for (JobType type : JobType.values()) {
            if (type.code == code) return type;
        }
        return null;
    }

    public static JobType fromCodeAndSceneType(int code, int sceneType) {
        for (JobType type : JobType.values()) {
            if (type.code == code && type.sceneType == sceneType) return type;
        }
        return null;
    }
}

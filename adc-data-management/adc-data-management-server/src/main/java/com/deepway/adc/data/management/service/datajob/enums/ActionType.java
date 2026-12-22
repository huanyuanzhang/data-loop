package com.deepway.adc.data.management.service.datajob.enums;

/**
 * 消息动作类型枚举
 */
public enum ActionType {
    AGENT_SIGN_IN("AGENT_SIGN_IN"),
    RAW_DATA_REPORT("RAW_DATA_REPORT"),
    JOB_DISPATCH("JOB_DISPATCH"),
    JOB_SCENE_RESULT_REPORT("JOB_SCENE_RESULT_REPORT"),
    JOB_QUERY_PULL("JOB_QUERY_PULL");

    private final String value;

    ActionType(String value) { this.value = value; }
    public String getValue() { return value; }

    public static ActionType fromValue(String value) {
        for (ActionType type : values()) {
            if (type.value.equals(value)) return type;
        }
        return null;
    }
}
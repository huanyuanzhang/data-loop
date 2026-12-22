package com.deepway.adc.data.management.service.datajob.enums;

/**
 * 消息大类枚举
 */
public enum MsgType {
    COMMAND("COMMAND"),
    ACK("ACK"),
    REPORT("REPORT");

    private final String value;

    MsgType(String value) { this.value = value; }
    public String getValue() { return value; }

    public static MsgType fromValue(String value) {
        for (MsgType type : values()) {
            if (type.value.equals(value)) return type;
        }
        return null;
    }
}

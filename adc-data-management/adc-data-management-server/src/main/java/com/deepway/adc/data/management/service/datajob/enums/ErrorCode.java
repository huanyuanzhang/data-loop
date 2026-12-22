package com.deepway.adc.data.management.service.datajob.enums;

/**
 * 错误码枚举
 */
public enum ErrorCode {

    SUCCESS("00000", "成功"),
    HANDLE_ERROR("HANDLE_ERROR", "消息处理失败"),
    ACTION_NOT_FOUND("ACTION_NOT_FOUND", "action未定义!"),
    ACTION_NOT_IMPLEMENTED("ACTION_NOT_IMPLEMENTED", "action未实现!"),
    AGENT_NOT_SIGNIN("AGENT_NOT_SIGNIN", "此消息必须先签到!"),
    HANDLE_FAIL("HANDLE_FAIL", "处理失败");

    private final String code;
    private final String desc;

    ErrorCode(String code, String desc) {
        this.code = code;
        this.desc = desc;
    }

    public String getCode() {
        return code;
    }

    public String getDesc() {
        return desc;
    }
}

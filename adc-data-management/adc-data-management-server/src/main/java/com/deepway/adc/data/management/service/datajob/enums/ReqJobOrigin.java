package com.deepway.adc.data.management.service.datajob.enums;

/**
 * 作业请求来源枚举
 */
public enum ReqJobOrigin {

    Web("web", "web端"),
    Cron("cron", "定时任务"),
    Event("event", "问题事件"),
    Tui("tui", "tui来源"),
    Trigger("trigger", "trigger来源");

    private final String code;
    private final String desc;

    ReqJobOrigin(String code, String desc) {
        this.code = code;
        this.desc = desc;
    }

    public String getCode() {
        return code;
    }

    public String getDesc() {
        return desc;
    }

    public static ReqJobOrigin fromCode(String code) {
        for (ReqJobOrigin origin : ReqJobOrigin.values()) {
            if (origin.code.equals(code)) {
                return origin;
            }
        }
        return null;
    }
}

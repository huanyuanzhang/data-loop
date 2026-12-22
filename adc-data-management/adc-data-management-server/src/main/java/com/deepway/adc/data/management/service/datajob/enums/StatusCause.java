package com.deepway.adc.data.management.service.datajob.enums;

/**
 * 作业状态变更原因枚举
 */
public enum StatusCause {

    OVERFLOW_COUNT("isOverflowCount", "处理超次"),
    OVERFLOW_DURATION("isOverflowDuration", "处理超时"),
    MANUAL_CANCEL("manualCancel", "手动取消"),
    MODIFY_CANCEL("modifyCancel", "请求修改取消"),
    PINGCODE_PARAM_CHANGED("pingcodeParamChanged", "PingCode参数变更，取消原作业"),
    PINGCODE_TUI_REMOVED("pingcodeTuiRemoved", "PingCode来源tui已取消，终止作业"),
    PINGCODE_WORK_ITEM_DELETED("pingcodeWorkItemDeleted", "PingCode工作项已删除，终止作业"),
    DELIVERY_TIMEOUT("deliveryTimeout", "下发超时，Agent未应答"),
    EVENT_REMOVED("eventRemoved", "事件记录已删除，终止作业"),
    ;

    private final String code;
    private final String desc;

    StatusCause(String code, String desc) {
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

package com.deepway.adc.data.management.enums.clip;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * Clip业务来源类型枚举
 */
@Getter
@AllArgsConstructor
public enum ClipSourceTypeEnum {

    COLLECTION("COLLECTION", "采集任务"),
    TRIGGER("TRIGGER", "触发数据"),
    PINGCODE("PINGCODE", "PingCode问题"),
    MANUAL("MANUAL", "手动创建"),
    MINING("MINING", "数据挖掘");

    private final String type;

    private final String desc;

}

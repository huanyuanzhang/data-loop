package com.deepway.adc.data.management.enums.rawdata;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 原始数据设备类型（主/从）
 */
@Getter
@AllArgsConstructor
public enum DeviceTypeEnum {

    MASTER("master"),
    SLAVE("slave"),
    ;

    private final String device;

}

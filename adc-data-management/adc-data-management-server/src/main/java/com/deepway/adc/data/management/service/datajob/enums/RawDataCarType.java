package com.deepway.adc.data.management.service.datajob.enums;

/**
 * 源数据车ID类型枚举
 */
public enum RawDataCarType {

    VIN("VIN", "车辆VIN"),
    NAME("NAME", "车辆名称");

    private final String code;
    private final String desc;

    RawDataCarType(String code, String desc) {
        this.code = code;
        this.desc = desc;
    }

    public String getCode() {
        return code;
    }

    public String getDesc() {
        return desc;
    }

    public static RawDataCarType fromCode(String code) {
        for (RawDataCarType type : RawDataCarType.values()) {
            if (type.code.equals(code)) {
                return type;
            }
        }
        return null;
    }
}

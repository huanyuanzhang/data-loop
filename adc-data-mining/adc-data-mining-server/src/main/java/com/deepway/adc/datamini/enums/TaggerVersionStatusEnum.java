package com.deepway.adc.datamini.enums;

/**
 * Tagger 版本状态（设计文档 §4.2）：同一 tagger 至多一个 ACTIVE
 */
public enum TaggerVersionStatusEnum {
    /** 生效版本（发起时作为声明版本携带） */
    ACTIVE,
    /** 已废弃（登记默认值，激活旧版本时新版本置回） */
    DEPRECATED
}

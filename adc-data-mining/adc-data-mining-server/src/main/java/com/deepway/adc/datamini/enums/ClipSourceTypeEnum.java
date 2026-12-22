package com.deepway.adc.datamini.enums;

/**
 * 数据来源类型枚举
 */
public enum ClipSourceTypeEnum {
    /** 数采 */
    COLLECTION,
    /** 触发器捕获 */
    TRIGGER,
    /** PingCode 关联 */
    PINGCODE,
    /** 手动创建 */
    MANUAL,
    /** 数据侧人工打标（CLIP 自动打标链路独占来源） */
    DC_MANUAL,
    /** 挖掘 */
    MINING,
    /** 非标准的 clip */
    OFFLINE_ANNOTATION
}

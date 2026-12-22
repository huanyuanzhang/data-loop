package com.deepway.adc.datamini.enums;

/**
 * 平台 run 状态（设计文档 §4.5 三表状态机之【平台执行机】），命名对齐 clip 级 exec_status
 */
public enum TaggerRunStatusEnum {
    /** 已发起，在途 */
    DISPATCHED,
    SUCCESS,
    FAILED,
    /** 超时巡检标记（§5.3） */
    TIMEOUT,
    /** 平台侧取消（仅反查可得） */
    CANCELLED
}

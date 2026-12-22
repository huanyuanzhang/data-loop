package com.deepway.adc.datamini.enums;

/**
 * 执行状态 exec_status（设计文档 §3.4 A）：描述"这一次打标动作跑得怎样"，存于 history / status
 */
public enum TaggerExecStatusEnum {
    PENDING,
    DISPATCHED,
    RUNNING,
    SUCCESS,
    FAILED,
    /** 超时（视同 FAILED，§3.4） */
    TIMEOUT,
    CANCELLED,
    /** 不适用/被排除 */
    SKIPPED
}

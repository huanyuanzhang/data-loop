package com.deepway.adc.datamini.enums;

/**
 * 触发模式 trigger_mode（设计文档 §4.5 tagging_task 触发维度）：谁发起的
 */
public enum TaggerTriggerModeEnum {
    /** 事件自动触发（ClipCreated / 攒满 N / 超时 T） */
    EVENT,
    /** 人工触发 */
    MANUAL,
    /** 定时调度触发（P1/P2 起使用） */
    SCHEDULED
}

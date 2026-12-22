package com.deepway.adc.datamini.enums;

/**
 * 发起批次状态（设计文档 §4.5 三表状态机之【发起结算机】）
 */
public enum TaggerDispatchBatchStatusEnum {
    /** 构造中 */
    BUILDING,
    /** 已发起，等回调 */
    DISPATCHED,
    /** 发起失败终态：调平台未建立任何 run，复用幂等键重试（P0 仅落状态 + 告警，重试留给 P1） */
    FAILED,
    /** 全部 run 终态且本批 clip 结果入账消解完毕 */
    SETTLED
}

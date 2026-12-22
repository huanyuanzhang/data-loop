package com.deepway.adc.datamini.enums;

/**
 * 尝试进展 progress_state（方案 D 新增，从 TaggerCoverageStateEnum 迁出）：
 * 描述"最近一次针对最新目标的尝试进展如何"，只由尝试态（B 组 attempt_status）算出，
 * 与覆盖度维度（{@link TaggerCoverageStateEnum}）互不干扰。
 * <p>
 * 失败 / 超时可见性由此枚举承载（监控 / 人工消化 / 重试入口），不影响达成态。
 */
public enum TaggerProgressStateEnum {
    /** 正在跑（attempt_status = PENDING / DISPATCHED / RUNNING，已在途） */
    IN_PROGRESS,
    /** 最近一次尝试失败（attempt_status = FAILED / TIMEOUT / CANCELLED / SKIPPED） */
    FAILED,
    /** 最近一次尝试成功（attempt_status = SUCCESS） */
    OK,
    /** 失败且超重试上限（P0 不产生，留 P1/P3） */
    DEAD
}

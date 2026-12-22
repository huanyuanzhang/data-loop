package com.deepway.adc.datamini.enums;

/**
 * 覆盖状态 coverage_state（设计文档 §3.4 B，方案 D 语义收敛为纯覆盖度维度）：
 * 描述"这个 clip 当前挂着哪个版本的标签、齐不齐"，只由达成态（A 组 achieved_version）算出。
 * <p>
 * 由 Requirement 与 Achievement 实时比对得出（Clip 详情页 G4 展示）；仅产生缺口的取值在缺口表落行。
 * 尝试进展（在途/失败）由 {@link TaggerProgressStateEnum} 单独表达，两者互不干扰。
 */
public enum TaggerCoverageStateEnum {
    /** 达成版本 = 目标版本或更高（achieved_version >= target_version） */
    COVERED,
    /** 从未达成（achieved_version 为空，含从未发起与发起后未成功） */
    MISSING,
    /** 达成版本 < 目标版本（打过但版本旧，标签产物仍在；P0 仅可视化，不建 RETAG 任务） */
    STALE,
    /** 不在 tagger 适用范围内 */
    EXCLUDED
}

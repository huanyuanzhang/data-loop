package com.deepway.adc.datamini.enums;

/**
 * 补扫分段状态 backfill_segment.status（设计文档 §4.5，D-04）。
 * <p>
 * FAILED 非终态：恢复后从 cursor 续跑回 RUNNING。
 */
public enum TaggerSegmentStatusEnum {
    /** 待启动 */
    PENDING,
    /** 扫描中（沿稳定序推进游标，每项在本任务内最多发起一次） */
    RUNNING,
    /** 段内扫描到 seq_to 且无在途 */
    DONE,
    /** 段执行中断（非终态，恢复后从 cursor 续跑回 RUNNING） */
    FAILED
}

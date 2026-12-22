package com.deepway.adc.datamini.enums;

/**
 * 任务结束原因 tagging_task.end_reason（设计文档 §4.5 / §6，D-06）。
 * <p>
 * 自然完成时为空；仅在特殊终结路径留痕。
 */
public enum TaggerTaskEndReasonEnum {
    /** 版本落后批量终结：任务 target_version 落后于当前 ACTIVE，剩余未发起项批量置尝试失败（D-06 规则 4） */
    VERSION_SUPERSEDED,
    /** 人工结束（CLOSED 收尾，D-05） */
    MANUAL_CLOSED
}

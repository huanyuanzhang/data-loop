package com.deepway.adc.data.collection.enums.tagging;

import lombok.AllArgsConstructor;
import lombok.Getter;

/** 批量任务执行状态，与单条 CLIP 的匹配状态分离。 */
@Getter
@AllArgsConstructor
public enum TagClipBatchStatusEnum {
    QUEUED(1),
    RUNNING(2),
    COMPLETED(3),
    FAILED(4),
    INTERRUPTED(5);

    private final Integer code;
}

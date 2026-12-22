package com.deepway.adc.data.management.enums.slice;

import lombok.AllArgsConstructor;
import lombok.Getter;

@Getter
@AllArgsConstructor
public enum SliceDataStatusEnum {
    NEW("new"),
    CREATED("created"),
    /** 切clip流水线触发成功（仅 alg+PingCode 来源切片流转到该状态），兜底任务据此排除已触发的切片 */
    CLIP_TRIGGERED("clip_triggered"),
    /** 切clip流水线回调成功，clip 已落库（终态） */
    CLIP_COMPLETED("clip_completed"),
    /** 切clip流水线回调失败/取消，暴露供人工排查（终态） */
    CLIP_FAILED("clip_failed");

    private final String status;

}

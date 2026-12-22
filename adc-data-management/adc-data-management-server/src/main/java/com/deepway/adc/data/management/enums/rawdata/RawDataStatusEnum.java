package com.deepway.adc.data.management.enums.rawdata;

import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 原始数据状态机：uploaded（入库默认）→ clip_triggered（切clip流水线触发成功）→
 * clip_completed（切分回调成功，终态）/ clip_failed（切分回调失败/取消，终态，人工排查）。
 * DB3 配对完整性仍由 pair_complete 表达，与本状态机无关。
 */
@Getter
@AllArgsConstructor
public enum RawDataStatusEnum {

    UPLOADED("uploaded"),
    /** 切clip流水线触发成功（ebag 触发扫描据此排除已触发的记录） */
    CLIP_TRIGGERED("clip_triggered"),
    /** 切clip流水线回调成功，clip 已落库（终态） */
    CLIP_COMPLETED("clip_completed"),
    /** 切clip流水线回调失败/取消，暴露供人工排查（终态） */
    CLIP_FAILED("clip_failed");

    private final String status;

}

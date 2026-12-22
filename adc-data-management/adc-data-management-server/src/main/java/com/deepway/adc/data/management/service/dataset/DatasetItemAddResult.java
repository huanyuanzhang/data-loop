package com.deepway.adc.data.management.service.dataset;

import lombok.Data;

import java.util.Map;

/**
 * 按 clipNo 批量添加条目的三类结果：
 * added = 实际新插入；skippedExisting = 已存在被跳过（含并发写入冲突跳过）；failed = 校验失败（明细见 failedReason）
 */
@Data
public class DatasetItemAddResult {

    /**
     * 实际新插入的条目数
     */
    private int added;

    /**
     * 已存在被跳过的条目数（含预查重跳过与并发 ON CONFLICT 跳过）
     */
    private int skippedExisting;

    /**
     * 校验失败的条目数（clip 不存在 / 状态不满足等）
     */
    private int failed;

    /**
     * 校验失败明细：clipNo -> reason
     */
    private Map<String, String> failedReason;
}

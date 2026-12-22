package com.deepway.adc.datamini.service.dto.tagger;

import lombok.Data;

/**
 * 补扫作业进度的 history 事实统计（D-04：进度取自 history，不用 gap 当前数/游标估算）。
 * <p>
 * 按 source_task_id 聚合 append-only 的 tagger_clip_tag_history：一行 = 一次真实执行事实，
 * 因此 attemptCount 天然含重试的重复尝试，successCount 为累计成功入账数。
 */
@Data
public class TaggerBackfillHistoryStatsBO {

    /** 累计尝试数（该任务名下 history 行数，含重试的多次尝试） */
    private long attemptCount;

    /** 累计成功数（exec_status = SUCCESS 的 history 行数） */
    private long successCount;

    /** 累计失败数（attemptCount - successCount） */
    private long failedCount;
}

package com.deepway.adc.datamini.enums;

/**
 * 作业行型判别 tagger_tagging_task.task_type。
 * <p>
 * REALTIME 为跨 tagger 攒批实例行（无分段概念，一实例一批次，收尾清点只看无在途 run）；
 * BACKFILL / RETAG / RETRY 为补扫作业行（单 tagger 单版本、分段续跑），终态判定须确认
 * 全部分段 DONE 且无在途 run，统一收口到 TaggerJobLifecycleService.tryComplete，
 * 任何其他路径不得直接将作业行置终态。
 */
public enum TaggerTaskTypeEnum {
    /** 跨 tagger 攒批实例 */
    REALTIME,
    /** 存量数据补扫作业 */
    BACKFILL,
    /** 指定版本重跑作业 */
    RETAG,
    /** 超时项全局重试作业 */
    RETRY
}

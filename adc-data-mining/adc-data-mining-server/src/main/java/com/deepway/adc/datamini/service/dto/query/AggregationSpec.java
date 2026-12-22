package com.deepway.adc.datamini.service.dto.query;

import java.util.List;

/** 聚合规格 */
public record AggregationSpec(
        String type,       // TAG / TIME / QUALITY
        String groupBy,    // tag_code / collect_time / quality_status
        String interval,   // HOUR / DAY / WEEK (TIME 聚合)
        String tagCategory,
        Integer maxBuckets,
        List<String> clipIds  // 交集后的 clipId 列表（Phase 2 下推）
) {
}

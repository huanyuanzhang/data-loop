package com.deepway.adc.datamini.service.dto.query;

import java.util.Map;

/** 单源聚合结果 */
public record SourceAggResult(Map<String, Long> buckets, long total) {
}

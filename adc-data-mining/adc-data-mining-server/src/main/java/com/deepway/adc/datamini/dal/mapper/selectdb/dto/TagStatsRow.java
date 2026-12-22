package com.deepway.adc.datamini.dal.mapper.selectdb.dto;


/**
 * 统计聚合出参 — 不可变
 *
 * @param tagCode      标签编码（groupBy=tag_value 时为类别编码；groupBy=tag_code 时为 tag_key）
 * @param tagValue     标签值（groupBy=tag_value 时）
 * @param clipCount    匹配 clip 数
 */
public record TagStatsRow(
        String tagCode,
        String tagName,
        String tagValue,
        Long clipCount
) {
}
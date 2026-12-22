package com.deepway.adc.data.management.service.viz.source;

/**
 * TAR 成员偏移信息（由 index.parquet 解析）
 */
public record TarMemberEntry(long start, long size, String logicalPath) {
}

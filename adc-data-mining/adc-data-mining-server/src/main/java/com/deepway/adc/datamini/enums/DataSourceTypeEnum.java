package com.deepway.adc.datamini.enums;

/**
 * 数据源类型枚举（用于 SourceAdapter 路由）
 */
public enum DataSourceTypeEnum {
    // clip 元数据源（PostgreSQL），对应 metadata SourceAdapter
    METADATA,
    // 打标结果源（SelectDB），对应 tagging SourceAdapter
    TAGGING
}

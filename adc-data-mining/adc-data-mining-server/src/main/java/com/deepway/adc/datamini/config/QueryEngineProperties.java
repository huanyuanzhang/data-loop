package com.deepway.adc.datamini.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * 查询引擎核心配置
 */
@Data
@Component
@ConfigurationProperties(prefix = "dataclip.query.engine")
public class QueryEngineProperties {

    /** 全局查询超时（ms） */
    private long globalTimeoutMs = 5000;

    /** 最大并发查询数 */
    private int maxConcurrentQueries = 50;

    /** 慢查询阈值（ms） */
    private long slowQueryThresholdMs = 3000;

    /** 慢查询日志开关 */
    private boolean slowQueryLogEnabled = true;

    /** 是否在查询响应中返回首批 tag 查询 SQL（暴露库表结构，线上应关闭） */
    private boolean sqlTraceEnabled = false;
}

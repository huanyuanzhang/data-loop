package com.deepway.adc.datamini.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * 分布统计配置
 */
@Data
@Component
@ConfigurationProperties(prefix = "dataclip.query.distribution")
public class DistributionProperties {

    /**
     * clipIds IN 子句分批大小：交集 clipIds 按此值切分后逐批下推统计，
     * 应用侧内存聚合（批次两两不相交，COUNT(DISTINCT) 计数跨批可加）
     */
    private int batchSize = 5000;

    /**
     * 统计样本上限：交集 clipIds 超过此值时仅统计前 maxClipIds 条，其余丢弃
     * （占比等统计口径仅覆盖截断后样本；符合条件的 clip 全量总数不受影响）
     */
    private int maxClipIds = 50000;
}

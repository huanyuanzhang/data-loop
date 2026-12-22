package com.deepway.adc.datamini.framework.observability;

import com.deepway.adc.datamini.controller.vo.clip.SourceExecutionDetailRespVO;
import com.deepway.adc.datamini.config.QueryEngineProperties;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import jakarta.annotation.Resource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.List;

/**
 * 查询指标记录器 — 结构化日志 + WARN 超时/错误/慢查询 + Micrometer
 *
 * 注册后的指标会被 MeterRegistry 持有，并通过 Spring Boot Actuator 的 /actuator/metrics 端点暴露出去，供 Prometheus 等监控系统采集。
 * 每次调用 register 时，如果同名+同标签的 Meter 已存在，Registry 会返回已有实例而不会重复创建。
 */
@Component
public class QueryMetricsRecorder {

    private static final Logger log = LoggerFactory.getLogger(QueryMetricsRecorder.class);

    @Resource
    private QueryEngineProperties engineProperties;
    @Resource
    private MeterRegistry meterRegistry;

    /**
     * 记录一次查询的完整指标
     */
    public void record(String queryId, String requestId, long totalCostMs,
                       String conditionDigest, List<SourceExecutionDetailRespVO> sources,
                       long mergedCount, List<String> errors) {
        // Timer
        Timer.builder("query.total.duration")
                .register(meterRegistry)
                .record(Duration.ofMillis(totalCostMs));

        for (SourceExecutionDetailRespVO detail : sources) {
            Timer.builder("query.source.duration")
                    .tag("source", detail.getSourceName())
                    .register(meterRegistry)
                    .record(Duration.ofMillis(detail.getCostMs()));

            if (detail.isTimeout()) {
                Counter.builder("query.source.timeout")
                        .tag("source", detail.getSourceName())
                        .register(meterRegistry).increment();
                log.warn("[query-engine] queryId={} source={} event=SOURCE_TIMEOUT costMs={} errorMsg=\"{}\" conditionDigest=\"{}\"",
                        queryId, detail.getSourceName(), detail.getCostMs(), detail.getErrorMsg(), conditionDigest);
            }
            if (detail.getErrorMsg() != null && !detail.isTimeout()) {
                Counter.builder("query.source.error")
                        .tag("source", detail.getSourceName())
                        .register(meterRegistry).increment();
                log.warn("[query-engine] queryId={} source={} event=SOURCE_ERROR costMs={} errorMsg=\"{}\" conditionDigest=\"{}\"",
                        queryId, detail.getSourceName(), detail.getCostMs(), detail.getErrorMsg(), conditionDigest);
            }
        }

        if (!errors.isEmpty()) {
            Counter.builder("query.source_unavailable").register(meterRegistry).increment();
        }

        // 慢查询日志
        if (engineProperties.isSlowQueryLogEnabled() && totalCostMs > engineProperties.getSlowQueryThresholdMs()) {
            String sourceCosts = sources.stream()
                    .map(s -> s.getSourceName() + ":" + s.getCostMs() + "ms")
                    .reduce((a, b) -> a + "," + b).orElse("");
            log.warn("[query-engine] queryId={} event=SLOW_QUERY totalCostMs={} slowThresholdMs={} conditionDigest=\"{}\" sourceCosts=[{}]",
                    queryId, totalCostMs, engineProperties.getSlowQueryThresholdMs(), conditionDigest, sourceCosts);
        }

        // 结构化 INFO 日志
        log.info("[query-engine] queryId={} requestId={} totalCostMs={} conditionDigest=\"{}\" mergedCount={} errors={}",
                queryId, requestId, totalCostMs, conditionDigest, mergedCount, errors);
    }
}

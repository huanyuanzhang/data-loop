package com.deepway.adc.datamini.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

import java.util.HashMap;
import java.util.Map;

/**
 * 熔断配置
 */
@Data
@Component
@ConfigurationProperties(prefix = "dataclip.query.circuit-breaker")
public class CircuitBreakerProperties {

    private boolean enabled = true;
    private long defaultTimeoutMs = 3000;
    private int defaultFailureThreshold = 5;
    private long defaultCooldownMs = 30000;
    private int defaultHalfOpenMaxAttempts = 1;
    private Map<String, SourceCircuitConfig> perSource = new HashMap<>();

    @Data
    public static class SourceCircuitConfig {
        private long timeoutMs = 3000;
        private int failureThreshold = 5;
        private long cooldownMs = 30000;
        private int halfOpenMaxAttempts = 1;
    }

    /**
     * 获取指定源的配置，未配置则返回默认配置
     */
    public SourceCircuitConfig getConfig(String sourceName) {
        return perSource.getOrDefault(sourceName, getDefaultConfig());
    }

    public SourceCircuitConfig getDefaultConfig() {
        SourceCircuitConfig config = new SourceCircuitConfig();
        config.setTimeoutMs(defaultTimeoutMs);
        config.setFailureThreshold(defaultFailureThreshold);
        config.setCooldownMs(defaultCooldownMs);
        config.setHalfOpenMaxAttempts(defaultHalfOpenMaxAttempts);
        return config;
    }
}

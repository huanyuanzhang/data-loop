package com.deepway.adc.datamini.framework.observability;

import jakarta.annotation.Resource;
import org.springframework.boot.actuate.health.Health;
import org.springframework.boot.actuate.health.HealthIndicator;
import org.springframework.stereotype.Component;

/**
 * 查询引擎健康检查 — Actuator HealthIndicator
 */
@Component
public class QueryEngineHealthIndicator implements HealthIndicator {

    @Resource
    private CircuitBreakerRegistry circuitBreakerRegistry;

    @Override
    public Health health() {
        var openBreaker = circuitBreakerRegistry.findOpenBreaker();
        if (openBreaker.isPresent()) {
            return Health.down()
                    .withDetail("circuitBreaker", "OPEN")
                    .withDetail("source", openBreaker.get())
                    .build();
        }
        return Health.up()
                .withDetail("circuitBreaker", "ALL_CLOSED")
                .build();
    }
}

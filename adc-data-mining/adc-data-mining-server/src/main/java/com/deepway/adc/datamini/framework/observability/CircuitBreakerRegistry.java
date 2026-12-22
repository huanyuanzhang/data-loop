package com.deepway.adc.datamini.framework.observability;

import com.deepway.adc.datamini.config.CircuitBreakerProperties;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Component;

import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 熔断器注册表 — 按 sourceName 集中管理
 */
@Component
public class CircuitBreakerRegistry {

    private final Map<String, CircuitBreaker> breakers = new ConcurrentHashMap<>();
    @Resource
    private CircuitBreakerProperties circuitBreakerProperties;

    /** 获取指定源的熔断器（不存在则自动创建） */
    public CircuitBreaker getBreaker(String sourceName) {
        return breakers.computeIfAbsent(sourceName,
                k -> new CircuitBreaker(k, circuitBreakerProperties.getConfig(k)));
    }

    /** 前置检查：遍历所有熔断器，返回第一个处于 OPEN 状态的 sourceName */
    public Optional<String> findOpenBreaker() {
        return breakers.entrySet().stream()
                .filter(e -> e.getValue().state() == CircuitBreaker.State.OPEN)
                .map(Map.Entry::getKey)
                .findFirst();
    }
}

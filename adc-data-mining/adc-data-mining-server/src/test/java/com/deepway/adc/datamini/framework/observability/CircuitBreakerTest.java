package com.deepway.adc.datamini.framework.observability;

import com.deepway.adc.datamini.config.CircuitBreakerProperties;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 熔断器状态机单测
 * <p>
 * 重点回归：HALF_OPEN 探测名额禁止双重消费——生产链路为
 * QueryExecutor（{@code allowRequest()} 消费名额）→ adapter（{@code rejectIfOpen()} 仅挡 OPEN）。
 * 若 adapter 层再调 {@code allowRequest()}，探测请求会被第二层拒绝且不 recordResult，
 * 状态机永久滞留 HALF_OPEN（外在表现即 cooldown 到期后仍持续 source_circuit_open）。
 */
class CircuitBreakerTest {

    private static CircuitBreakerProperties.SourceCircuitConfig config(int failureThreshold,
                                                                       long cooldownMs,
                                                                       int halfOpenMaxAttempts) {
        CircuitBreakerProperties.SourceCircuitConfig config = new CircuitBreakerProperties.SourceCircuitConfig();
        config.setFailureThreshold(failureThreshold);
        config.setCooldownMs(cooldownMs);
        config.setHalfOpenMaxAttempts(halfOpenMaxAttempts);
        return config;
    }

    @Test
    void shouldOpenAfterConsecutiveFailuresReachThreshold() {
        CircuitBreaker breaker = new CircuitBreaker("tagging", config(2, 60_000, 1));

        breaker.recordResult(false);
        assertTrue(breaker.allowRequest(), "未达阈值前应正常放行");

        breaker.recordResult(false);
        assertFalse(breaker.allowRequest(), "连续失败达到阈值后应转 OPEN 拒绝");
    }

    @Test
    void shouldRejectWhileCooldownNotElapsed() {
        CircuitBreaker breaker = new CircuitBreaker("tagging", config(1, 60_000, 1));

        breaker.recordResult(false);
        assertFalse(breaker.allowRequest(), "冷却未到期应保持 OPEN 拒绝");
        assertTrue(breaker.rejectIfOpen(), "冷却未到期时第二道检查应拒绝");
    }

    @Test
    void shouldAllowSingleProbeAfterCooldownElapsed() {
        // cooldownMs=0：OPEN 后冷却立即到期
        CircuitBreaker breaker = new CircuitBreaker("tagging", config(1, 0, 1));

        breaker.recordResult(false);
        assertTrue(breaker.allowRequest(), "冷却到期后首个请求应获得探测资格（OPEN→HALF_OPEN）");
    }

    @Test
    void shouldRejectSecondProbeWhenHalfOpenWindowExhausted() {
        CircuitBreaker breaker = new CircuitBreaker("tagging", config(1, 0, 1));

        breaker.recordResult(false);
        assertTrue(breaker.allowRequest(), "首个探测请求放行");
        assertFalse(breaker.allowRequest(), "探测窗口耗尽后其余请求应拒绝");
    }

    /**
     * 核心回归：探测名额只允许消费一次。
     * executor 层 allowRequest() 消费名额后，adapter 层的 rejectIfOpen() 必须放行（HALF_OPEN 非 OPEN），
     * 探测成功后状态机回到 CLOSED——若 adapter 层二次消费名额，本用例在 rejectIfOpen 前即已卡死。
     */
    @Test
    void shouldCloseLoopWhenProbeSucceedsWithoutDoubleConsumption() {
        CircuitBreaker breaker = new CircuitBreaker("tagging", config(1, 0, 1));

        breaker.recordResult(false);
        // executor 层前置检查：消费探测名额并放行
        assertTrue(breaker.allowRequest());
        // adapter 层第二道检查：不消费名额，HALF_OPEN 应放行
        assertFalse(breaker.rejectIfOpen(), "第二道检查不得二次消费探测名额");
        // 探测成功驱动状态机闭环
        breaker.recordResult(true);
        assertTrue(breaker.allowRequest(), "探测成功后应回到 CLOSED 正常放行");
    }

    @Test
    void shouldReopenAndAllowReprobeAfterCooldownWhenProbeFails() {
        // cooldownMs=0：探测失败回 OPEN 后冷却立即到期（"冷却内拒绝"场景由 shouldRejectWhileCooldownNotElapsed 覆盖）
        CircuitBreaker breaker = new CircuitBreaker("tagging", config(1, 0, 1));

        breaker.recordResult(false);
        assertTrue(breaker.allowRequest(), "首轮探测放行");

        // 探测失败：HALF_OPEN → OPEN，halfOpenAttempts 随转换重置
        breaker.recordResult(false);
        assertTrue(breaker.allowRequest(), "冷却到期后应允许再次探测（名额已随转换重置）");
    }
}

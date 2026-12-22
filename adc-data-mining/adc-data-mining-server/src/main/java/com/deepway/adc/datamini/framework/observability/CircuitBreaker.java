package com.deepway.adc.datamini.framework.observability;

import com.deepway.adc.datamini.config.CircuitBreakerProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

/**
 * 熔断器状态机实现
 * <p>
 * CLOSED → OPEN（达到失败阈值）→ HALF_OPEN（冷却到期）→ CLOSED（探测成功）/ OPEN（探测失败）
 */
public class CircuitBreaker {

    private static final Logger log = LoggerFactory.getLogger(CircuitBreaker.class);

    public enum State {
        // 闭合：正常放行，连续失败达到阈值后转 OPEN
        CLOSED,
        // 打开：直接拒绝调用，冷却时间到期后转 HALF_OPEN
        OPEN,
        // 半开：限量放行探测，探测成功转 CLOSED、失败转回 OPEN
        HALF_OPEN
    }

    private final String sourceName;
    private final int failureThreshold;
    private final long cooldownMs;
    private final int halfOpenMaxAttempts;

    private final AtomicReference<State> state = new AtomicReference<>(State.CLOSED);
    private final AtomicInteger consecutiveFailures = new AtomicInteger(0);
    private final AtomicInteger halfOpenAttempts = new AtomicInteger(0);
    private volatile long lastFailureTime;

    public CircuitBreaker(String sourceName, CircuitBreakerProperties.SourceCircuitConfig config) {
        this.sourceName = sourceName;
        this.failureThreshold = config.getFailureThreshold();
        this.cooldownMs = config.getCooldownMs();
        this.halfOpenMaxAttempts = config.getHalfOpenMaxAttempts();
    }

    /**
     * 记录执行结果，驱动状态转换
     */
    public void recordResult(boolean success) {
        State currentState = state.get();
        if (currentState == State.HALF_OPEN) {
            if (success) {
                state.set(State.CLOSED);
                consecutiveFailures.set(0);
                log.info("[{}] CircuitBreaker HALF_OPEN -> CLOSED (probe succeeded)", sourceName);
            } else {
                state.set(State.OPEN);
                lastFailureTime = System.currentTimeMillis();
                halfOpenAttempts.set(0);
                log.warn("[{}] CircuitBreaker HALF_OPEN -> OPEN (probe failed), re-entering cooldown {}ms",
                        sourceName, cooldownMs);
            }
        } else if (currentState == State.CLOSED) {
            if (success) {
                consecutiveFailures.set(0);
            } else {
                int failures = consecutiveFailures.incrementAndGet();
                if (failures >= failureThreshold) {
                    state.set(State.OPEN);
                    lastFailureTime = System.currentTimeMillis();
                    log.warn("[{}] CircuitBreaker CLOSED -> OPEN (consecutive failures={}, threshold={})",
                            sourceName, failures, failureThreshold);
                }
            }
        }
    }

    /**
     * 前置检查：判断是否允许请求通过（消费 HALF_OPEN 探测名额）
     * <p>
     * 复用 {@link #state()} 的 OPEN→HALF_OPEN 自动转换，此处不再重复 cooldown 判断
     * <p>
     * 注意：同一调用链上本方法只能调用一次——HALF_OPEN 下每次调用都会消费一个探测名额，
     * 下游层应使用不消费名额的 {@link #rejectIfOpen()} 做第二道检查
     */
    public boolean allowRequest() {
        State currentState = state();
        if (currentState == State.CLOSED) {
            return true;
        }
        if (currentState == State.OPEN) {
            return false;
        }
        // HALF_OPEN：限制探测请求数量
        return halfOpenAttempts.incrementAndGet() <= halfOpenMaxAttempts;
    }

    /**
     * 第二道检查（不消费探测名额）：仅当 OPEN（冷却未到期）时拒绝
     * <p>
     * 供同一调用链上已通过 {@link #allowRequest()} 检查的下游层复用（如 adapter 模板基类）。
     * 生产链路为 QueryExecutor（allowRequest 消费探测名额+限流）→ adapter（本方法仅挡 OPEN）。
     * 若下游再调 {@link #allowRequest()} 会对同一请求二次消费探测名额：探测请求被第二层
     * 拒绝且不走 recordResult，状态机将永久滞留 HALF_OPEN——外在表现即 cooldown 到期后
     * 仍持续 source_circuit_open、无任何半开探测。
     */
    public boolean rejectIfOpen() {
        return state() == State.OPEN;
    }

    public State state() {
        if (state.get() == State.OPEN
                && System.currentTimeMillis() - lastFailureTime >= cooldownMs) {
            if (state.compareAndSet(State.OPEN, State.HALF_OPEN)) {
                halfOpenAttempts.set(0);
                log.info("[{}] CircuitBreaker OPEN -> HALF_OPEN (cooldown {}ms elapsed, probe window: {} attempt)",
                        sourceName, cooldownMs, halfOpenMaxAttempts);
            }
        }
        return state.get();
    }

    public String getSourceName() {
        return sourceName;
    }

    public int getConsecutiveFailures() {
        return consecutiveFailures.get();
    }
}

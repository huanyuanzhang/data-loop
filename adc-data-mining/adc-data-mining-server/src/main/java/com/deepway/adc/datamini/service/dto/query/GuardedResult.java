package com.deepway.adc.datamini.service.dto.query;

import com.deepway.adc.datamini.enums.QueryEngineErrorCodeEnum;

/**
 * 守卫执行结果 — 统一携带值/错误，避免 Optional 的 null 语义歧义
 *
 * @param <T> 执行结果类型
 * @param value 成功时的结果值（失败时为 null）
 * @param kind   失败类型（成功时为 null）
 * @param error  对外错误码映射载体，前缀取自 {@link QueryEngineErrorCodeEnum}
 */
public record GuardedResult<T>(T value, FailureKind kind, String error) {

    public enum FailureKind {
        // 数据源熔断已打开，本次未发起调用
        CIRCUIT_OPEN,
        // 数据源调用超时
        TIMEOUT,
        // 数据源调用抛出异常
        ERROR
    }

    public boolean success() {
        return kind == null;
    }

    public static <T> GuardedResult<T> ok(T value) {
        return new GuardedResult<>(value, null, null);
    }

    public static <T> GuardedResult<T> circuitOpen(String sourceName) {
        return new GuardedResult<>(null, FailureKind.CIRCUIT_OPEN, QueryEngineErrorCodeEnum.SOURCE_CIRCUIT_OPEN.error(sourceName));
    }

    public static <T> GuardedResult<T> timeout(String sourceName) {
        return new GuardedResult<>(null, FailureKind.TIMEOUT, QueryEngineErrorCodeEnum.SOURCE_TIMEOUT.error(sourceName));
    }

    public static <T> GuardedResult<T> error(String sourceName) {
        return new GuardedResult<>(null, FailureKind.ERROR, QueryEngineErrorCodeEnum.SOURCE_UNAVAILABLE.error(sourceName));
    }
}

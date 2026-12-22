package com.deepway.adc.datamini.service.support;

import com.deepway.adc.datamini.controller.vo.clip.SourceExecutionDetailRespVO;
import com.deepway.adc.datamini.config.CircuitBreakerProperties;
import com.deepway.adc.datamini.enums.QueryEngineErrorCodeEnum;
import com.deepway.adc.datamini.framework.exception.ConditionValueInvalidException;
import com.deepway.adc.datamini.framework.observability.CircuitBreaker;
import com.deepway.adc.datamini.framework.observability.CircuitBreakerRegistry;
import com.deepway.adc.datamini.service.adapter.impl.AbstractDataSourceAdapter;
import com.deepway.adc.datamini.service.dto.query.GuardedResult;
import com.deepway.adc.datamini.service.dto.query.QueryContext;
import com.deepway.adc.datamini.service.dto.query.QueryPlan;
import com.deepway.adc.datamini.service.dto.query.SourceQueryResult;
import jakarta.annotation.Resource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.util.*;
import java.util.concurrent.*;
import java.util.function.Supplier;

/**
 * 查询执行器 — Phase 2：前置熔断检查 + CompletableFuture 并行 + 独立线程池
 */
@Component
public class QueryExecutor {

    private static final Logger log = LoggerFactory.getLogger(QueryExecutor.class);

    @Resource(name = "query-executor")
    private Executor queryExecutorPool;
    @Resource
    private CircuitBreakerRegistry circuitBreakerRegistry;
    @Resource
    private CircuitBreakerProperties circuitBreakerProperties;

    /**
     * 前置熔断检查 + 并行执行所有 sourcePlan
     */
    public void execute(QueryPlan plan, QueryContext context) {
        // 并行执行，每个数据源使用独立配置的超时时间
        Map<String, CompletableFuture<SourceQueryResult>> futures = new LinkedHashMap<>();

        for (QueryPlan.SourcePlan sourcePlan : plan.sourcePlans()) {
            String sourceName = sourcePlan.sourceName();
            // 前置熔断检查：per-source，仅跳过熔断打开的源，避免无关源熔断误杀当前源（对齐 executeGuarded 语义）
            if (circuitBreakerProperties.isEnabled()
                    && !circuitBreakerRegistry.getBreaker(sourceName).allowRequest()) {
                context.addError(QueryEngineErrorCodeEnum.SOURCE_CIRCUIT_OPEN.error(sourceName));
                context.addSourceResult(sourceName, SourceQueryResult.error(0, "circuit open"));
                context.executionDetails().add(new SourceExecutionDetailRespVO(
                        sourceName, 0, 0, false, "circuit open"));
                continue;
            }
            long timeoutMs = circuitBreakerProperties.getConfig(sourceName).getTimeoutMs();
            CompletableFuture<SourceQueryResult> future = supplyWithTimeout(
                            sourceName, () -> sourcePlan.adapter().query(context))
                    .exceptionally(ex -> {
                        ConditionValueInvalidException invalid = findConditionValueInvalid(ex);
                        if (invalid != null) {
                            // 参数错误豁免（A+B 方案三层联动第 2 层）：不转 SourceQueryResult.error
                            // （否则被引擎归一化为 source_unavailable 10005 可重试，错误语义丢失），
                            // 重抛给引擎入口归一为确定性 20006
                            throw new CompletionException(invalid);
                        }
                        if (ex instanceof TimeoutException || ex.getCause() instanceof TimeoutException) {
                            if (circuitBreakerProperties.isEnabled()) {
                                circuitBreakerRegistry.getBreaker(sourceName).recordResult(false);
                            }
                            return SourceQueryResult.timeout(timeoutMs, "timeout after " + timeoutMs + "ms");
                        }
                        log.error("[{}] execution error", sourceName, ex);
                        return SourceQueryResult.error(0, ex.getMessage());
                    });
            futures.put(sourceName, future);
        }

        // 等待所有完成（fail-closed 异常在 exceptionally 重抛，由 joinAll 还原为裸异常）
        joinAll(futures.values().toArray(CompletableFuture[]::new));

        // 收集结果
        for (Map.Entry<String, CompletableFuture<SourceQueryResult>> entry : futures.entrySet()) {
            try {
                SourceQueryResult result = entry.getValue().get();
                context.addSourceResult(entry.getKey(), result);
                context.executionDetails().add(new SourceExecutionDetailRespVO(
                        entry.getKey(), result.hitCount(), result.costMs(),
                        result.isTimeout(), result.errorMsg()));

                if (result.isTimeout()) {
                    context.addError(QueryEngineErrorCodeEnum.SOURCE_TIMEOUT.error(entry.getKey()));
                }
                if (result.errorMsg() != null && !result.isTimeout()) {
                    context.addError(QueryEngineErrorCodeEnum.SOURCE_UNAVAILABLE.error(entry.getKey()));
                }
            } catch (Exception e) {
                log.error("[{}] result collection error", entry.getKey(), e);
                context.addSourceResult(entry.getKey(), SourceQueryResult.error(0, e.getMessage()));
                context.addError(QueryEngineErrorCodeEnum.SOURCE_UNAVAILABLE.error(entry.getKey()));
            }
        }
    }

    /**
     * 前置熔断检查 + 并行执行所有 sourcePlan
     */
    public void executeAppointPlan(QueryPlan plan, QueryContext context, String sourceName) {
        // 前置熔断检查：仅检查当前源，避免无关源熔断误杀当前源（对齐 executeGuarded 的 per-source 语义）
        if (circuitBreakerProperties.isEnabled()
                && !circuitBreakerRegistry.getBreaker(sourceName).allowRequest()) {
            context.addError(QueryEngineErrorCodeEnum.SOURCE_CIRCUIT_OPEN.error(sourceName));
            return;
        }

        // 执行，每个数据源使用独立配置的超时时间
        Map<String, CompletableFuture<SourceQueryResult>> futures = new LinkedHashMap<>();

        QueryPlan.SourcePlan sourcePlan = plan.sourcePlans().stream().filter(s -> sourceName.equals(s.sourceName())).findFirst().orElse(null);
        if (sourcePlan == null) {
            throw new IllegalArgumentException("数据源不存在：" + sourceName);
        }

        long timeoutMs = circuitBreakerProperties.getConfig(sourceName).getTimeoutMs();
            CompletableFuture<SourceQueryResult> future = supplyWithTimeout(
                    sourceName, () -> sourcePlan.adapter().query(context))
                    .exceptionally(ex -> {
                        ConditionValueInvalidException invalid = findConditionValueInvalid(ex);
                        if (invalid != null) {
                            // 参数错误豁免（同 execute()）：重抛给引擎入口归一，不转 error 结果
                            throw new CompletionException(invalid);
                        }
                        if (ex instanceof TimeoutException || ex.getCause() instanceof TimeoutException) {
                            if (circuitBreakerProperties.isEnabled()) {
                                circuitBreakerRegistry.getBreaker(sourceName).recordResult(false);
                            }
                            return SourceQueryResult.timeout(timeoutMs, "timeout after " + timeoutMs + "ms");
                        }
                        log.error("[{}] execution error", sourceName, ex);
                        return SourceQueryResult.error(0, ex.getMessage());
                    });
        futures.put(sourceName, future);

        // 等待所有完成（fail-closed 异常在 exceptionally 重抛，由 joinAll 还原为裸异常）
        joinAll(futures.values().toArray(CompletableFuture[]::new));

        // 收集结果
        for (Map.Entry<String, CompletableFuture<SourceQueryResult>> entry : futures.entrySet()) {
            try {
                SourceQueryResult result = entry.getValue().get();
                context.addSourceResult(entry.getKey(), result);
                context.executionDetails().add(new SourceExecutionDetailRespVO(
                        entry.getKey(), result.hitCount(), result.costMs(),
                        result.isTimeout(), result.errorMsg()));

                if (result.isTimeout()) {
                    context.addError(QueryEngineErrorCodeEnum.SOURCE_TIMEOUT.error(entry.getKey()));
                }
                if (result.errorMsg() != null && !result.isTimeout()) {
                    context.addError(QueryEngineErrorCodeEnum.SOURCE_UNAVAILABLE.error(entry.getKey()));
                }
            } catch (Exception e) {
                log.error("[{}] result collection error", entry.getKey(), e);
                context.addSourceResult(entry.getKey(), SourceQueryResult.error(0, e.getMessage()));
                context.addError(QueryEngineErrorCodeEnum.SOURCE_UNAVAILABLE.error(entry.getKey()));
            }
        }
    }

    /**
     * 单源守卫执行 — 不依赖 QueryPlan，供直查路径复用熔断/超时/失败计数
     * <p>
     * 语义基准对齐 {@link AbstractDataSourceAdapter#query}（L2 单源驱动层）：
     *   - 前置检查使用 per-source {@code allowRequest()}，而非全局 {@code findOpenBreaker()}。
     *   - 每次执行后都调用 {@code recordResult(成功/失败)}，成功重置 consecutiveFailures，失败驱动状态机。
     *
     * @param sourceName 数据源名称，决定熔断器与 per-source 超时配置
     * @param task       查询任务
     * @return 成功携带结果；失败携带错误串（source_circuit_open:/source_timeout:/source_unavailable: 前缀）
     */
    public <T> GuardedResult<T> executeGuarded(String sourceName, Supplier<T> task) {
        CircuitBreaker breaker = circuitBreakerProperties.isEnabled()
                ? circuitBreakerRegistry.getBreaker(sourceName) : null;

        // 前置熔断检查：per-source，避免被无关源误杀
        if (breaker != null && !breaker.allowRequest()) {
            return GuardedResult.circuitOpen(sourceName);
        }

        try {
            T value = supplyWithTimeout(sourceName, task).join();
            // 成功：重置 consecutiveFailures（对齐 adapter L2 语义）
            if (breaker != null) {
                breaker.recordResult(true);
            }
            return GuardedResult.ok(value);
        } catch (CompletionException ex) {
            ConditionValueInvalidException invalid = findConditionValueInvalid(ex);
            if (invalid != null) {
                // 参数错误豁免（A+B 方案三层联动第 2 层）：不 recordResult(false)（不污染熔断计数）、
                // 不转 GuardedResult.error（否则被归一化为 source_unavailable 10005 可重试），裸异常重抛
                throw invalid;
            }
            Throwable cause = ex.getCause() != null ? ex.getCause() : ex;
            if (cause instanceof TimeoutException) {
                // 超时显式计入熔断失败计数（既有实践规范）
                if (breaker != null) {
                    breaker.recordResult(false);
                }
                return GuardedResult.timeout(sourceName);
            }
            log.error("[{}] guarded execution error", sourceName, ex);
            // 普通异常同样计入失败计数（对齐 adapter L2 语义）
            if (breaker != null) {
                breaker.recordResult(false);
            }
            return GuardedResult.error(sourceName);
        }
    }

    /**
     * 多任务并行守卫执行 — 每个任务独立 per-source 熔断检查 + 独立超时
     * <p>
     * 语义对齐 {@link #executeGuarded}：
     * <ul>
     *   <li>前置检查使用 per-source {@code allowRequest()}，非全局 {@code findOpenBreaker()}
     *   <li>每次执行后调用 {@code recordResult(成功/失败)}，成功重置 consecutiveFailures
     *   <li>TIMEOUT 和 ERROR 分支都显式计入失败计数
     * </ul>
     *
     * @param tasks sourceName → 查询任务映射（保持插入顺序）
     * @return sourceName → GuardedResult 映射（顺序与输入一致）
     */
    public <T> Map<String, GuardedResult<T>> executeGuardedParallel(
            Map<String, Supplier<T>> tasks) {

        Map<String, CompletableFuture<GuardedResult<T>>> futures = new LinkedHashMap<>();

        for (Map.Entry<String, Supplier<T>> entry : tasks.entrySet()) {
            final String sourceName = entry.getKey();
            final Supplier<T> task = entry.getValue();
            final CircuitBreaker breaker = circuitBreakerProperties.isEnabled()
                    ? circuitBreakerRegistry.getBreaker(sourceName) : null;

            // 前置熔断检查：per-source allowRequest
            if (breaker != null && !breaker.allowRequest()) {
                futures.put(sourceName,
                        CompletableFuture.completedFuture(GuardedResult.circuitOpen(sourceName)));
                continue;
            }

            long timeoutMs = circuitBreakerProperties.getConfig(sourceName).getTimeoutMs();

            CompletableFuture<GuardedResult<T>> future = CompletableFuture
                    .supplyAsync(() -> {
                        try {
                            T value = task.get();
                            // 成功：重置 consecutiveFailures
                            if (breaker != null) {
                                breaker.recordResult(true);
                            }
                            return GuardedResult.ok(value);
                        } catch (ConditionValueInvalidException invalid) {
                            // 参数错误豁免：不 recordResult(false)（不污染熔断计数），
                            // 重抛后由 exceptionally / joinAll 还原为裸异常给引擎入口归一
                            throw invalid;
                        } catch (Exception ex) {
                            log.error("[{}] parallel guarded execution error", sourceName, ex);
                            // 普通异常同样计入失败计数
                            if (breaker != null) {
                                breaker.recordResult(false);
                            }
                            return GuardedResult.<T>error(sourceName);
                        }
                    }, queryExecutorPool)
                    .orTimeout(timeoutMs, TimeUnit.MILLISECONDS)
                    .exceptionally(ex -> {
                        ConditionValueInvalidException invalid = findConditionValueInvalid(ex);
                        if (invalid != null) {
                            // 参数错误豁免（同 executeGuarded）：不 recordResult(false)、不转 error 结果
                            throw new CompletionException(invalid);
                        }
                        Throwable cause = (ex instanceof CompletionException && ex.getCause() != null)
                                ? ex.getCause() : ex;
                        if (cause instanceof TimeoutException) {
                            // 超时显式计入失败计数
                            if (breaker != null) {
                                breaker.recordResult(false);
                            }
                            return GuardedResult.<T>timeout(sourceName);
                        }
                        // 兜底：supplyAsync 内部已 try-catch，此处不应到达
                        log.error("[{}] unexpected exceptionally handler", sourceName, ex);
                        if (breaker != null) {
                            breaker.recordResult(false);
                        }
                        return GuardedResult.<T>error(sourceName);
                    });

            futures.put(sourceName, future);
        }

        // 等待所有完成（对齐 execute() 的 allOf().join() 模式；fail-closed 异常由 joinAll 还原为裸异常重抛）
        joinAll(futures.values().toArray(CompletableFuture[]::new));

        // 收集结果
        Map<String, GuardedResult<T>> results = new LinkedHashMap<>();
        for (Map.Entry<String, CompletableFuture<GuardedResult<T>>> entry : futures.entrySet()) {
            results.put(entry.getKey(), entry.getValue().join());
        }
        return results;
    }

    /**
     * 等待全部完成，并把 fail-closed 异常（{@link ConditionValueInvalidException}）还原为裸异常重抛。
     * <p>
     * exceptionally 处理器已把其余异常转为结果对象，此处的 join 只会因 fail-closed 重抛而失败；
     * CompletionException 可能多层嵌套（exceptionally 内重抛 / allOf 聚合），沿 cause 链查找。
     */
    private static void joinAll(CompletableFuture<?>[] futures) {
        try {
            CompletableFuture.allOf(futures).join();
        } catch (CompletionException ex) {
            ConditionValueInvalidException invalid = findConditionValueInvalid(ex);
            if (invalid != null) {
                throw invalid;
            }
            throw ex;
        }
    }

    /**
     * 沿 cause 链查找 {@link ConditionValueInvalidException}（CompletionException / ExecutionException
     * 包裹与多层嵌套均覆盖）；未命中返回 null。
     */
    private static ConditionValueInvalidException findConditionValueInvalid(Throwable ex) {
        Throwable cause = ex;
        while (cause != null) {
            if (cause instanceof ConditionValueInvalidException invalid) {
                return invalid;
            }
            cause = cause.getCause();
        }
        return null;
    }

    /**
     * 返回 CompletableFuture，由调用方决定并行（allOf）或同步（join）
     * 不隐含 join，不破坏 execute() 的多源并行语义
     */
    private <T> CompletableFuture<T> supplyWithTimeout(String sourceName, Supplier<T> task) {
        long timeoutMs = circuitBreakerProperties.getConfig(sourceName).getTimeoutMs();
        return CompletableFuture.supplyAsync(task, queryExecutorPool)
                .orTimeout(timeoutMs, TimeUnit.MILLISECONDS);
    }
}

package com.deepway.adc.datamini.service.adapter.impl;

import com.deepway.adc.datamini.controller.vo.clip.SourceExecutionDetailRespVO;
import com.deepway.adc.datamini.config.CircuitBreakerProperties;
import com.deepway.adc.datamini.framework.observability.CircuitBreaker;
import com.deepway.adc.datamini.framework.observability.CircuitBreakerRegistry;
import com.deepway.adc.datamini.framework.exception.ConditionValueInvalidException;
import com.deepway.adc.datamini.service.adapter.DataSourceAdapter;
import com.deepway.adc.datamini.service.dto.query.AggregationSpec;
import com.deepway.adc.datamini.service.dto.query.QueryContext;
import com.deepway.adc.datamini.service.dto.query.SourceAggResult;
import com.deepway.adc.datamini.service.dto.query.SourceCountResult;
import com.deepway.adc.datamini.service.dto.query.SourceQueryResult;
import jakarta.annotation.Resource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 数据源适配器模板基类 — 封装超时/埋点/熔断
 */
public abstract class AbstractDataSourceAdapter implements DataSourceAdapter {

    protected final Logger log = LoggerFactory.getLogger(getClass());

    @Resource
    protected CircuitBreakerRegistry circuitBreakerRegistry;

    @Resource
    protected CircuitBreakerProperties circuitBreakerProperties;

    /** 子类提供 sourceName */
    @Override
    public abstract String getSourceName();

    /** 获取当前 Adapter 对应的熔断器 */
    protected CircuitBreaker circuitBreaker() {
        return circuitBreakerRegistry.getBreaker(getSourceName());
    }

    @Override
    public SourceQueryResult query(QueryContext context) {
        long start = System.currentTimeMillis();
        try {
            // 第二道熔断检查：仅挡 OPEN，不消费 HALF_OPEN 探测名额——探测名额已由 QueryExecutor
            // 前置检查（allowRequest）消费，此处若再调 allowRequest 会对同一请求二次消费名额，
            // 探测请求被拒且不 recordResult，状态机将永久滞留 HALF_OPEN（cooldown 后仍持续熔断）
            if (circuitBreakerProperties.isEnabled() && circuitBreaker().rejectIfOpen()) {
                log.warn("[{}] CircuitBreaker OPEN, rejecting request", getSourceName());
                return SourceQueryResult.error(0, "CircuitBreaker OPEN");
            }
            SourceQueryResult result = doQuery(context);
            if (circuitBreakerProperties.isEnabled()) {
                circuitBreaker().recordResult(result.errorMsg() == null);
            }
            long cost = System.currentTimeMillis() - start;
            return new SourceQueryResult(result.clipIds(), result.hitCount(), result.totalCount(), cost,
                    result.isTimeout(), result.errorMsg());
        } catch (ConditionValueInvalidException e) {
            // 参数错误豁免（A+B 方案三层联动第 1 层）：原样重抛——不 recordResult(false)
            // （参数错误不污染熔断计数，避免把用户的填错升级成源不可用）、不转 errorMsg
            // （否则被执行器归一化为 source_unavailable 10005 可重试，错误语义丢失）
            throw e;
        } catch (Exception e) {
            if (circuitBreakerProperties.isEnabled()) {
                circuitBreaker().recordResult(false);
            }
            long cost = System.currentTimeMillis() - start;
            log.error("[{}] query error", getSourceName(), e);
            return SourceQueryResult.error(cost, e.getMessage());
        }
    }

    /** 子类实现实际查询逻辑 */
    protected abstract SourceQueryResult doQuery(QueryContext context);

    @Override
    public SourceAggResult aggregate(QueryContext context, AggregationSpec spec) {
        try {
            return doAggregate(context, spec);
        } catch (Exception e) {
            log.error("[{}] aggregate error", getSourceName(), e);
            return new SourceAggResult(java.util.Map.of(), 0);
        }
    }

    protected abstract SourceAggResult doAggregate(QueryContext context, AggregationSpec spec);

    @Override
    public SourceCountResult count(QueryContext context) {
        try {
            return doCount(context);
        } catch (ConditionValueInvalidException e) {
            // 参数错误豁免（同 query()）：不转 (0,0)——静默归零与静默放大同属误导
            throw e;
        } catch (Exception e) {
            log.error("[{}] count error", getSourceName(), e);
            return new SourceCountResult(0, 0);
        }
    }

    protected abstract SourceCountResult doCount(QueryContext context);

    /** 构建执行详情 */
    public SourceExecutionDetailRespVO buildExecutionDetail(SourceQueryResult result) {
        return new SourceExecutionDetailRespVO(
                getSourceName(), result.hitCount(), result.costMs(),
                result.isTimeout(), result.errorMsg());
    }
}

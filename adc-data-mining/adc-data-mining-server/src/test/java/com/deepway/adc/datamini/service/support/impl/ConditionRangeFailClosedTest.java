package com.deepway.adc.datamini.service.support.impl;

import com.deepway.adc.framework.common.exception.ServiceException;
import com.deepway.adc.datamini.config.CircuitBreakerProperties;
import com.deepway.adc.datamini.config.TagScopeProperties;
import com.deepway.adc.datamini.controller.vo.clip.TimeRangeReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipQueryReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipQueryRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ConditionGroupReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ConditionReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ErrorInfoRespVO;
import com.deepway.adc.datamini.controller.vo.clip.PageReqVO;
import com.deepway.adc.datamini.controller.vo.clip.SourceExecutionDetailRespVO;
import com.deepway.adc.datamini.enums.ConditionLogicEnum;
import com.deepway.adc.datamini.enums.ConditionOperatorEnum;
import com.deepway.adc.datamini.enums.ConditionValueTypeEnum;
import com.deepway.adc.datamini.enums.QueryEngineErrorCodeEnum;
import com.deepway.adc.datamini.framework.exception.ConditionValueInvalidException;
import com.deepway.adc.datamini.framework.observability.CircuitBreakerRegistry;
import com.deepway.adc.datamini.framework.observability.QueryMetricsRecorder;
import com.deepway.adc.datamini.service.adapter.impl.AbstractDataSourceAdapter;
import com.deepway.adc.datamini.service.adapter.tagging.DtRangeResolver;
import com.deepway.adc.datamini.service.adapter.tagging.TagFilterFolder;
import com.deepway.adc.datamini.service.adapter.tagging.TagFormRouter;
import com.deepway.adc.datamini.service.adapter.tagging.TagScopeRegistry;
import com.deepway.adc.datamini.service.dto.query.QueryPlan;
import com.deepway.adc.datamini.service.dto.query.TagScope;
import com.deepway.adc.datamini.service.support.QueryExecutor;
import com.deepway.adc.datamini.service.support.QueryPlanBuilder;
import com.deepway.adc.datamini.service.dto.query.AggregationSpec;
import com.deepway.adc.datamini.service.dto.query.QueryContext;
import com.deepway.adc.datamini.service.dto.query.SourceAggResult;
import com.deepway.adc.datamini.service.dto.query.SourceCountResult;
import com.deepway.adc.datamini.service.dto.query.SourceQueryResult;
import org.junit.jupiter.api.Test;

import java.lang.reflect.Field;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;

/**
 * A+B 方案 fail-closed 三层联动回归（设计 §6.1 / §6.2 / §8.1）：
 * 数据源层豁免重抛（不污染熔断计数）→ 引擎入口归一（execute 20006 / count 与 intersectClipIds 30007），
 * 绝不静默降级（丢条件 / 空桶 / total=0）。
 */
class ConditionRangeFailClosedTest {

    private static final String INVALID_DETAIL = "tag_ego_speed 的 value.min(10) 不能大于 value.max(1)";

    // ==================== 数据源层豁免（第 1 层） ====================

    @Test
    void shouldRethrowConditionValueInvalidFromQueryWithoutRecordingFailure() throws Exception {
        StubAdapter adapter = createAdapter(new ConditionValueInvalidException(INVALID_DETAIL));

        ConditionValueInvalidException exception = assertThrows(ConditionValueInvalidException.class,
                () -> adapter.query(null));

        assertEquals(INVALID_DETAIL, exception.getMessage());
        // 参数错误不污染熔断计数（recordResult(false) 未被调用）
        assertEquals(0, adapter.failureCount());
    }

    @Test
    void shouldRecordFailureForOrdinaryExceptionAsControl() throws Exception {
        StubAdapter adapter = createAdapter(new IllegalStateException("boom"));

        SourceQueryResult result = adapter.query(null);

        assertEquals("boom", result.errorMsg());
        assertEquals(1, adapter.failureCount());
    }

    @Test
    void shouldRethrowConditionValueInvalidFromCountWithoutRecordingFailure() throws Exception {
        StubAdapter adapter = createAdapter(new ConditionValueInvalidException(INVALID_DETAIL));

        assertThrows(ConditionValueInvalidException.class, () -> adapter.count(null));

        // 不转 (0,0)——统计静默归零与静默放大同属误导
        assertEquals(0, adapter.failureCount());
    }

    // ==================== 引擎入口归一（第 3 层） ====================

    @Test
    void shouldReturn20006ErrorResponseFromExecute() throws Exception {
        QueryEngineImpl queryEngine = queryEngineWithMetricsStub();

        ClipQueryRespVO response = queryEngine.execute(requestWithInvalidRange());

        assertEquals(1, response.getErrors().size());
        ErrorInfoRespVO errorInfo = response.getErrors().get(0);
        assertEquals("20006", errorInfo.getErrorCode());
        assertEquals("20006:" + INVALID_DETAIL, errorInfo.getBusinessCode());
        assertEquals("标签条件区间值非法：" + INVALID_DETAIL, errorInfo.getMessage());
    }

    @Test
    void shouldThrow30007FromCountInsteadOfSilentZeroTotal() {
        QueryEngineImpl queryEngine = new QueryEngineImpl();

        ServiceException exception = assertThrows(ServiceException.class,
                () -> queryEngine.count(requestWithInvalidRange()));

        assertEquals(30007, exception.getCode());
        assertTrue(exception.getMessage().contains(INVALID_DETAIL), exception.getMessage());
    }

    @Test
    void shouldThrow30007FromIntersectClipIdsInsteadOfEmptyBucket() {
        QueryEngineImpl queryEngine = new QueryEngineImpl();

        ServiceException exception = assertThrows(ServiceException.class,
                () -> queryEngine.intersectClipIds(null, null, invalidTagFilter(), null));

        assertEquals(30007, exception.getCode());
        assertTrue(exception.getMessage().contains(INVALID_DETAIL), exception.getMessage());
    }

    @Test
    void shouldReturn20008ForInvalidResultSource() throws Exception {
        QueryEngineImpl queryEngine = queryEngineWithMetricsStub();

        var response = queryEngine.execute(new ClipQueryReqVO(null, null, null, null,
                List.of("NOT_A_SOURCE"), new PageReqVO(1, 20), null, null));

        assertEquals(1, response.getErrors().size());
        assertEquals("20008", response.getErrors().get(0).getErrorCode());
        assertTrue(response.getErrors().get(0).getMessage().contains("NOT_A_SOURCE"));
    }

    @Test
    void shouldThrow30132FromCountForInvalidResultSource() throws Exception {
        QueryEngineImpl queryEngine = queryEngineWithMetricsStub();

        ServiceException exception = assertThrows(ServiceException.class,
                () -> queryEngine.count(new ClipQueryReqVO(null, null, null, null,
                        List.of("NOT_A_SOURCE"), new PageReqVO(1, 20), null, null)));

        assertEquals(30132, exception.getCode());
    }

    // ==================== 枚举行为（调度链路重试判定） ====================

    @Test
    void shouldTreat20006AsDeterministicAndResolvable() {
        assertEquals("20006", QueryEngineErrorCodeEnum.resolveCode("20006:" + INVALID_DETAIL));
        assertEquals("20006", QueryEngineErrorCodeEnum.CONDITION_RANGE_INVALID.getValue());
        assertTrue(QueryEngineErrorCodeEnum.isDeterministic("20006", "标签条件区间值非法：" + INVALID_DETAIL));
        assertFalse(QueryEngineErrorCodeEnum.isDeterministic("10005", "source_unavailable:tagging"));
    }

    // ==================== 统一路径协议拒绝不受旧路由开关影响 ====================

    @Test
    void shouldRejectCrossDomainOrBeforeExecutorWithLegacyScopeDisabled() throws Exception {
        for (boolean combined : List.of(false, true)) {
            QueryExecutor executor = mock(QueryExecutor.class);
            QueryEngineImpl engine = unifiedEngine(executor, combined);
            ConditionGroupReqVO weather = validGroup("weather");
            ConditionGroupReqVO vehicle = validGroup("vehicle");
            vehicle.setJoiner(ConditionLogicEnum.OR);
            ClipQueryReqVO request = validRequest(List.of(weather, vehicle));

            // 连续超过熔断阈值的非法请求仍只走预检，不进入查询执行器。
            for (int i = 0; i < 6; i++) {
                ClipQueryRespVO response = engine.execute(request);
                assertEquals("20007", response.getErrors().get(0).getErrorCode());
            }
            verifyNoInteractions(executor);
        }
    }

    @Test
    void shouldRejectNestedJoinerBeforeExecutorWithLegacyScopeDisabled() throws Exception {
        QueryExecutor executor = mock(QueryExecutor.class);
        QueryEngineImpl engine = unifiedEngine(executor, false);
        ConditionGroupReqVO child = validGroup("vehicle");
        child.setJoiner(ConditionLogicEnum.AND);
        ClipQueryReqVO request = validRequest(List.of(
                ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(), List.of(child))));

        assertEquals("20007", engine.execute(request).getErrors().get(0).getErrorCode());
        verifyNoInteractions(executor);
    }

    @Test
    void shouldRejectMissingDtBeforeExecutorWithLegacyScopeDisabled() throws Exception {
        QueryExecutor executor = mock(QueryExecutor.class);
        QueryEngineImpl engine = unifiedEngine(executor, false);
        ClipQueryReqVO request = validRequest(List.of(validGroup("vehicle")));
        request.setCollectTime(null);

        assertEquals("10007", engine.execute(request).getErrors().get(0).getErrorCode());
        verifyNoInteractions(executor);
    }

    @Test
    void shouldRejectInvalidTagStructureFromCountInsteadOfSilentZero() throws Exception {
        for (boolean combined : List.of(false, true)) {
            for (List<ConditionGroupReqVO> groups : invalidTagStructures()) {
                QueryExecutor executor = mock(QueryExecutor.class);
                QueryEngineImpl engine = unifiedEngine(executor, combined);

                ServiceException exception = assertThrows(ServiceException.class,
                        () -> engine.count(validRequest(groups)));

                assertEquals(30004, exception.getCode());
                assertTrue(exception.getMessage().contains("20007"), exception.getMessage());
                verifyNoInteractions(executor);
            }
        }
    }

    @Test
    void shouldRejectInvalidTagStructureFromIntersectInsteadOfEmptyBucket() throws Exception {
        for (boolean combined : List.of(false, true)) {
            for (List<ConditionGroupReqVO> groups : invalidTagStructures()) {
                QueryExecutor executor = mock(QueryExecutor.class);
                QueryEngineImpl engine = unifiedEngine(executor, combined);

                ServiceException exception = assertThrows(ServiceException.class,
                        () -> engine.intersectClipIds(validRequest(groups).getCollectTime(), null, groups, null));

                assertEquals(30004, exception.getCode());
                assertTrue(exception.getMessage().contains("20007"), exception.getMessage());
                verifyNoInteractions(executor);
            }
        }
    }

    private static List<List<ConditionGroupReqVO>> invalidTagStructures() {
        ConditionGroupReqVO vehicle = validGroup("vehicle");
        vehicle.setJoiner(ConditionLogicEnum.OR);
        ConditionGroupReqVO nested = validGroup("vehicle");
        nested.setJoiner(ConditionLogicEnum.AND);
        return List.of(List.of(validGroup("weather"), vehicle),
                List.of(ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(), List.of(nested))));
    }

    private static QueryEngineImpl unifiedEngine(QueryExecutor executor, boolean combined) throws Exception {
        QueryEngineImpl engine = queryEngineWithMetricsStub();
        TagScopeProperties properties = new TagScopeProperties();
        TagFormRouter router = new TagFormRouter();
        setField(router, "tagScopeProperties", properties);
        setField(router, "tagScopeRegistry", new TagScopeRegistry() {
            @Override
            public EnumSet<TagScope> scopeOf(String tagCode) {
                return EnumSet.of("weather".equals(tagCode) ? TagScope.EGO : TagScope.TARGET);
            }
        });
        setField(engine, "tagFormRouter", router);
        setField(engine, "tagFilterFolder", new TagFilterFolder());
        setField(engine, "dtRangeResolver", new DtRangeResolver());
        setField(engine, "queryExecutor", executor);
        setField(engine, "planBuilder", new QueryPlanBuilder() {
            @Override
            public QueryPlan build(ClipQueryReqVO request) {
                return new QueryPlan(combined
                        ? List.of(new QueryPlan.SourcePlan("tagging", null), new QueryPlan.SourcePlan("metadata", null))
                        : List.of(new QueryPlan.SourcePlan("tagging", null)));
            }
        });
        return engine;
    }

    private static ClipQueryReqVO validRequest(List<ConditionGroupReqVO> groups) {
        return new ClipQueryReqVO(new TimeRangeReqVO("2026-01-01", "2026-01-31", null),
                null, null, groups, null, new PageReqVO(1, 20), null, null);
    }

    private static ConditionGroupReqVO validGroup(String field) {
        ConditionReqVO condition = new ConditionReqVO();
        condition.setField(field);
        condition.setOperator(ConditionOperatorEnum.EQ);
        condition.setValueType(ConditionValueTypeEnum.STRING);
        condition.setValue("v");
        return ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(condition), List.of());
    }

    // ==================== 辅助 ====================

    private static QueryEngineImpl queryEngineWithMetricsStub() throws Exception {
        QueryEngineImpl queryEngine = new QueryEngineImpl();
        setField(queryEngine, "metricsRecorder", new QueryMetricsRecorder() {
            @Override
            public void record(String queryId, String requestId, long totalCostMs, String conditionDigest,
                               List<SourceExecutionDetailRespVO> sources, long mergedCount, List<String> errors) {
                // 指标桩：错误路径断言不依赖指标登记
            }
        });
        return queryEngine;
    }

    private static ClipQueryReqVO requestWithInvalidRange() {
        return new ClipQueryReqVO(null, null, null, invalidTagFilter(), null, new PageReqVO(1, 20), null, null);
    }

    private static List<ConditionGroupReqVO> invalidTagFilter() {
        Map<String, Object> value = new LinkedHashMap<>();
        value.put("min", 10);
        value.put("max", 1);

        ConditionReqVO cond = new ConditionReqVO();
        cond.setField("tag_ego_speed");
        cond.setOperator(ConditionOperatorEnum.BETWEEN);
        cond.setValueType(ConditionValueTypeEnum.NUMBER);
        cond.setValue(value);
        return List.of(ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(cond), List.of()));
    }

    private static StubAdapter createAdapter(RuntimeException failure) throws Exception {
        CircuitBreakerProperties properties = new CircuitBreakerProperties();
        properties.setEnabled(true);
        CircuitBreakerRegistry registry = new CircuitBreakerRegistry();
        setField(registry, "circuitBreakerProperties", properties);

        StubAdapter adapter = new StubAdapter(failure);
        setField(adapter, "circuitBreakerRegistry", registry);
        setField(adapter, "circuitBreakerProperties", properties);
        return adapter;
    }

    private static void setField(Object target, String fieldName, Object fieldValue) throws Exception {
        Class<?> clazz = target.getClass();
        while (clazz != null) {
            try {
                Field field = clazz.getDeclaredField(fieldName);
                field.setAccessible(true);
                field.set(target, fieldValue);
                return;
            } catch (NoSuchFieldException e) {
                clazz = clazz.getSuperclass();
            }
        }
        throw new NoSuchFieldException(fieldName);
    }

    /**
     * 数据源适配器桩：查询/计数固定抛指定异常，用于验证豁免与熔断计数的差分行为
     */
    private static final class StubAdapter extends AbstractDataSourceAdapter {

        private final RuntimeException failure;

        private StubAdapter(RuntimeException failure) {
            this.failure = failure;
        }

        @Override
        public String getSourceName() {
            return "tagging";
        }

        @Override
        public Set<String> getSupportedFields() {
            return Set.of("tag_ego_speed");
        }

        @Override
        public boolean supports(ConditionGroupReqVO conditions) {
            return true;
        }

        @Override
        protected SourceQueryResult doQuery(QueryContext context) {
            throw failure;
        }

        @Override
        protected SourceAggResult doAggregate(QueryContext context, AggregationSpec spec) {
            throw failure;
        }

        @Override
        protected SourceCountResult doCount(QueryContext context) {
            throw failure;
        }

        private int failureCount() {
            return circuitBreaker().getConsecutiveFailures();
        }
    }
}

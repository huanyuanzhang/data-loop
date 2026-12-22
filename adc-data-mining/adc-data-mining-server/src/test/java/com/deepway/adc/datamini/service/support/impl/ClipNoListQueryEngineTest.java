package com.deepway.adc.datamini.service.support.impl;

import com.deepway.adc.datamini.config.TagScopeProperties;
import com.deepway.adc.datamini.controller.vo.clip.ConditionGroupReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ConditionReqVO;
import com.deepway.adc.datamini.controller.vo.clip.DatasetRefReqVO;
import com.deepway.adc.datamini.controller.vo.clip.TimeRangeReqVO;
import com.deepway.adc.datamini.enums.ConditionLogicEnum;
import com.deepway.adc.datamini.enums.ConditionOperatorEnum;
import com.deepway.adc.datamini.enums.ConditionValueTypeEnum;
import com.deepway.adc.datamini.service.adapter.tagging.DtRangeResolver;
import com.deepway.adc.datamini.service.adapter.tagging.TagFilterFolder;
import com.deepway.adc.datamini.service.adapter.tagging.TagFormRouter;
import com.deepway.adc.datamini.service.adapter.tagging.TagScopeRegistry;
import com.deepway.adc.datamini.service.dto.query.QueryContext;
import com.deepway.adc.datamini.service.dto.query.QueryPlan;
import com.deepway.adc.datamini.service.dto.query.SourceQueryResult;
import com.deepway.adc.datamini.service.dto.query.TagScope;
import com.deepway.adc.datamini.service.support.QueryExecutor;
import com.deepway.adc.datamini.service.support.QueryPlanBuilder;
import com.deepway.adc.framework.common.exception.ServiceException;
import org.junit.jupiter.api.Test;

import java.lang.reflect.Field;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;

/**
 * clipNoList 全量查询的引擎语义回归：
 * 数据源失败 fail-fast（不返回部分结果）、累积达到 maxSize 立即停止拉取、旧 intersectClipIds 全量语义不变、dataset 下传。
 */
class ClipNoListQueryEngineTest {

    private static final int MAX_SIZE = 10000;

    @Test
    void shouldFailFastWhenTaggingSourceUnavailable() throws Exception {
        QueryEngineImpl engine = engineWithPlan(mock(QueryExecutor.class), "tagging");

        ServiceException exception = assertThrows(ServiceException.class,
                () -> engine.intersectClipNoList(collectTime(), null, null, validTagFilter(), null, MAX_SIZE));

        assertEquals(30012, exception.getCode());
        assertTrue(exception.getMessage().contains("tagging"), exception.getMessage());
    }

    @Test
    void shouldFailFastWhenMetadataSourceUnavailable() throws Exception {
        QueryEngineImpl engine = engineWithPlan(mock(QueryExecutor.class), "metadata");

        ServiceException exception = assertThrows(ServiceException.class,
                () -> engine.intersectClipNoList(collectTime(), null, null, null, null, MAX_SIZE));

        assertEquals(30012, exception.getCode());
        assertTrue(exception.getMessage().contains("metadata"), exception.getMessage());
    }

    @Test
    void shouldFailFastForLegacyIntersectClipIdsWhenSourceUnavailable() throws Exception {
        QueryEngineImpl engine = engineWithPlan(mock(QueryExecutor.class), "tagging");

        ServiceException exception = assertThrows(ServiceException.class,
                () -> engine.intersectClipIds(collectTime(), null, validTagFilter(), null));

        assertEquals(30012, exception.getCode());
        assertTrue(exception.getMessage().contains("tagging"), exception.getMessage());
    }

    @Test
    void shouldThrowWhenCollectTimeMissingForIntersectClipIds() throws Exception {
        QueryEngineImpl engine = engineWithPlan(mock(QueryExecutor.class), "tagging");

        ServiceException exception = assertThrows(ServiceException.class,
                () -> engine.intersectClipIds(null, null, validTagFilter(), null));

        assertEquals(30003, exception.getCode());
    }

    @Test
    void shouldPassDatasetIntoQueryContext() throws Exception {
        QueryExecutor executor = mock(QueryExecutor.class);
        List<DatasetRefReqVO> capturedDatasets = new ArrayList<>();
        doAnswer(invocation -> {
            capturedDatasets.add(invocation.getArgument(1, QueryContext.class).dataset());
            return null;
        }).when(executor).executeAppointPlan(any(), any(), any());
        QueryEngineImpl engine = engineWithPlan(executor, "tagging");
        DatasetRefReqVO dataset = new DatasetRefReqVO();
        dataset.setDatasetId(1L);
        dataset.setVersionId(2L);

        assertThrows(ServiceException.class,
                () -> engine.intersectClipNoList(collectTime(), dataset, null, validTagFilter(), null, MAX_SIZE));

        assertEquals(List.of(dataset), capturedDatasets);
    }

    @Test
    void shouldThrow30007ForInvalidRangeFromIntersectClipNoList() {
        QueryEngineImpl engine = new QueryEngineImpl();

        ServiceException exception = assertThrows(ServiceException.class,
                () -> engine.intersectClipNoList(null, null, null, invalidTagFilter(), null, MAX_SIZE));

        assertEquals(30007, exception.getCode());
        assertTrue(exception.getMessage().contains("tag_ego_speed"), exception.getMessage());
    }

    @Test
    void shouldStopTagOnlyQueryAsSoonAsLimitReached() throws Exception {
        QueryExecutor executor = mock(QueryExecutor.class);
        AtomicInteger taggingCalls = new AtomicInteger();
        doAnswer(invocation -> {
            QueryContext context = invocation.getArgument(1, QueryContext.class);
            context.addSourceResult("tagging", taggingCalls.getAndIncrement() == 0
                    ? new SourceQueryResult(List.of("c1", "c2", "c3"), 3, 0, 0, false, null)
                    : SourceQueryResult.empty(0));
            return null;
        }).when(executor).executeAppointPlan(any(), any(), any());
        QueryEngineImpl engine = engineWithPlan(executor, "tagging");

        List<String> result = engine.intersectClipNoList(collectTime(), null, null, validTagFilter(), null, 3);

        assertEquals(List.of("c1", "c2", "c3"), result);
        assertEquals(1, taggingCalls.get(), "达到上限后不应再拉取下一批");
    }

    @Test
    void shouldStopMetadataOnlyQueryAsSoonAsLimitReached() throws Exception {
        QueryExecutor executor = mock(QueryExecutor.class);
        AtomicInteger metadataCalls = new AtomicInteger();
        doAnswer(invocation -> {
            QueryContext context = invocation.getArgument(1, QueryContext.class);
            context.addSourceResult("metadata", metadataCalls.getAndIncrement() == 0
                    ? new SourceQueryResult(List.of("c1", "c2"), 2, 0, 0, false, null)
                    : SourceQueryResult.empty(0));
            return null;
        }).when(executor).executeAppointPlan(any(), any(), any());
        QueryEngineImpl engine = engineWithPlan(executor, "metadata");

        List<String> result = engine.intersectClipNoList(collectTime(), null, null, null, null, 2);

        assertEquals(List.of("c1", "c2"), result);
        assertEquals(1, metadataCalls.get(), "达到上限后不应再拉取下一批");
    }

    @Test
    void shouldStopCombinedQueryAsSoonAsLimitReached() throws Exception {
        QueryExecutor executor = mock(QueryExecutor.class);
        AtomicInteger taggingCalls = new AtomicInteger();
        doAnswer(invocation -> {
            QueryContext context = invocation.getArgument(1, QueryContext.class);
            if ("tagging".equals(invocation.getArgument(2, String.class))) {
                taggingCalls.incrementAndGet();
                context.addSourceResult("tagging",
                        new SourceQueryResult(List.of("c1", "c2"), 2, 0, 0, false, null));
            } else {
                List<String> clipIds = context.clipIds();
                context.addSourceResult("metadata",
                        new SourceQueryResult(clipIds, clipIds.size(), 0, 0, false, null));
            }
            return null;
        }).when(executor).executeAppointPlan(any(), any(), any());
        QueryEngineImpl engine = engineWithPlan(executor, "tagging", "metadata");

        List<String> result = engine.intersectClipNoList(collectTime(), null, null, validTagFilter(), null, 2);

        assertEquals(List.of("c1", "c2"), result);
        assertEquals(1, taggingCalls.get(), "达到上限后不应再拉取下一批");
    }

    private static QueryEngineImpl engineWithPlan(QueryExecutor executor, String... sourceNames) throws Exception {
        QueryEngineImpl engine = new QueryEngineImpl();
        TagFormRouter router = new TagFormRouter();
        setField(router, "tagScopeProperties", new TagScopeProperties());
        setField(router, "tagScopeRegistry", new TagScopeRegistry() {
            @Override
            public EnumSet<TagScope> scopeOf(String tagCode) {
                return EnumSet.of(TagScope.EGO);
            }
        });
        setField(engine, "tagFormRouter", router);
        setField(engine, "tagFilterFolder", new TagFilterFolder());
        setField(engine, "dtRangeResolver", new DtRangeResolver());
        setField(engine, "queryExecutor", executor);
        setField(engine, "planBuilder", new QueryPlanBuilder() {
            @Override
            public QueryPlan build(com.deepway.adc.datamini.controller.vo.clip.ClipQueryReqVO request) {
                return new QueryPlan(java.util.Arrays.stream(sourceNames)
                        .map(name -> new QueryPlan.SourcePlan(name, null))
                        .toList());
            }
        });
        return engine;
    }

    private static TimeRangeReqVO collectTime() {
        return new TimeRangeReqVO("2026-01-01", "2026-01-31", null);
    }

    private static List<ConditionGroupReqVO> validTagFilter() {
        ConditionReqVO condition = new ConditionReqVO();
        condition.setField("weather");
        condition.setOperator(ConditionOperatorEnum.EQ);
        condition.setValueType(ConditionValueTypeEnum.STRING);
        condition.setValue("v");
        return List.of(ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(condition), List.of()));
    }

    private static List<ConditionGroupReqVO> invalidTagFilter() {
        Map<String, Object> value = new LinkedHashMap<>();
        value.put("min", 10);
        value.put("max", 1);

        ConditionReqVO condition = new ConditionReqVO();
        condition.setField("tag_ego_speed");
        condition.setOperator(ConditionOperatorEnum.BETWEEN);
        condition.setValueType(ConditionValueTypeEnum.NUMBER);
        condition.setValue(value);
        return List.of(ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(condition), List.of()));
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
}

package com.deepway.adc.datamini.service.support;

import com.deepway.adc.datamini.controller.vo.clip.ClipQueryReqVO;
import com.deepway.adc.datamini.controller.vo.clip.MetadataFilterReqVO;
import com.deepway.adc.datamini.controller.vo.clip.PageReqVO;
import com.deepway.adc.datamini.controller.vo.clip.TimeRangeReqVO;
import com.deepway.adc.datamini.service.adapter.DataSourceAdapter;
import com.deepway.adc.datamini.service.dto.query.QueryPlan;
import org.junit.jupiter.api.Test;

import java.lang.reflect.Field;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * QueryPlanBuilder Metadata 过滤条件存在性判定测试。
 */
class QueryPlanBuilderTest {

    private final QueryPlanBuilder builder = new QueryPlanBuilder();

    @Test
    void shouldRecognizeTaskTypeListAsMetadataFilter() {
        MetadataFilterReqVO filter = new MetadataFilterReqVO();
        filter.setTaskTypeList(List.of("no_label"));

        assertTrue(builder.hasMetadataFilter(filter));
    }

    @Test
    void shouldIgnoreEmptyTaskTypeList() {
        MetadataFilterReqVO filter = new MetadataFilterReqVO();
        filter.setTaskTypeList(List.of());

        assertFalse(builder.hasMetadataFilter(filter));
    }

    @Test
    void shouldExcludeMetadataSourceWhenOnlyClipNosPresent() throws Exception {
        MetadataFilterReqVO filter = new MetadataFilterReqVO();
        filter.setClipNos(List.of("clip_E2520_0038"));

        assertFalse(builder.hasMetadataFilter(filter),
                "clipNos 与单参数 clipNo 同为跨源下推条件，不驱动计划组成");

        QueryPlanBuilder planBuilder = planBuilderWithSources();
        QueryPlan plan = planBuilder.build(new ClipQueryReqVO(
                new TimeRangeReqVO("2026-01-01", "2026-01-31", null),
                null, filter, null, List.of("AI"), new PageReqVO(1, 20), null, null));

        assertEquals(List.of("tagging"),
                plan.sourcePlans().stream().map(QueryPlan.SourcePlan::sourceName).toList(),
                "clipNos-only + resultSources 应仅 tagging 源（clipNos 由宽表下推），不得误入策略D");
    }

    @Test
    void shouldIncludeTaggingSourceWhenOnlyResultSourcesPresent() throws Exception {
        QueryPlanBuilder planBuilder = planBuilderWithSources();

        QueryPlan plan = planBuilder.build(request(List.of("AI")));

        assertEquals(List.of("tagging"),
                plan.sourcePlans().stream().map(QueryPlan.SourcePlan::sourceName).toList());
    }

    @Test
    void shouldIgnoreBlankResultSourcesForTaggingPlan() throws Exception {
        QueryPlanBuilder planBuilder = planBuilderWithSources();

        QueryPlan plan = planBuilder.build(request(List.of(" ")));

        assertTrue(plan.sourcePlans().stream().noneMatch(source -> "tagging".equals(source.sourceName())),
                "空白来源不得触发 tagging 源");
    }

    private static QueryPlanBuilder planBuilderWithSources() throws Exception {
        QueryPlanBuilder planBuilder = new QueryPlanBuilder();
        DataSourceAdapter metadata = mock(DataSourceAdapter.class);
        when(metadata.getSourceName()).thenReturn("metadata");
        DataSourceAdapter tagging = mock(DataSourceAdapter.class);
        when(tagging.getSourceName()).thenReturn("tagging");
        setField(planBuilder, "adapters", List.of(metadata, tagging));
        return planBuilder;
    }

    private static ClipQueryReqVO request(List<String> resultSources) {
        return new ClipQueryReqVO(new TimeRangeReqVO("2026-01-01", "2026-01-31", null),
                null, null, null, resultSources, new PageReqVO(1, 20), null, null);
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

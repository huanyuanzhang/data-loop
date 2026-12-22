package com.deepway.adc.datamini.service.impl;

import com.deepway.adc.datamini.config.DistributionProperties;
import com.deepway.adc.datamini.controller.vo.clip.ConditionGroupReqVO;
import com.deepway.adc.datamini.controller.vo.clip.MetadataFilterReqVO;
import com.deepway.adc.datamini.controller.vo.clip.TimeRangeReqVO;
import com.deepway.adc.datamini.controller.vo.distribution.AllDistributionRespVO;
import com.deepway.adc.datamini.controller.vo.distribution.DistributionReqVO;
import com.deepway.adc.datamini.enums.ConditionLogicEnum;
import com.deepway.adc.datamini.enums.QualityStatusEnum;
import com.deepway.adc.datamini.repository.ClipRepository;
import com.deepway.adc.datamini.repository.query.tag.TagSearchQuery;
import com.deepway.adc.datamini.repository.query.tag.TagStatWarehouseQuery;
import com.deepway.adc.datamini.repository.selectdb.TagStatRepository;
import com.deepway.adc.datamini.service.adapter.tagging.DtRangeResolver;
import com.deepway.adc.datamini.service.adapter.tagging.DtRangeResolver.DtRange;
import com.deepway.adc.datamini.service.adapter.tagging.TagFormRouter;
import com.deepway.adc.datamini.service.adapter.tagging.TagFormRouter.TagQueryForm;
import com.deepway.adc.datamini.service.adapter.tagging.TagFormRouter.TargetIdPredicate;
import com.deepway.adc.datamini.service.adapter.tagging.TaggingQueryBuilder;
import com.deepway.adc.datamini.service.dto.query.GuardedResult;
import com.deepway.adc.datamini.service.support.QueryEngine;
import com.deepway.adc.datamini.service.support.QueryExecutor;
import com.deepway.adc.datamini.service.support.QueryPlanBuilder;
import com.deepway.adc.datamini.service.support.TagStatCategoryTagRegistry;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.lang.reflect.Field;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 分布统计的打标来源（resultSources）语义 —— 整体人群过滤：
 * <ul>
 *   <li>resultSources 非空时收窄 intersectClipIds 的 clip 集合，四个统计与 total 共用同一收窄交集，
 *       且全部回退交集慢路径（time/quality 直查与 dist-tag 数仓快查均不消费来源条件）；</li>
 *   <li>无来源过滤时 dist-tag 仍可走数仓快查（clipNo/clipNos/vehicleIds 下推，分母取 clip 表 COUNT）；</li>
 *   <li>慢路径 stats 查询把 resultSources 传入 TagSearchQuery，按来源过滤 tag 行。</li>
 * </ul>
 */
class DistributionServiceImplTest {

    private static final TimeRangeReqVO COLLECT_TIME = new TimeRangeReqVO("2026-01-01", "2026-01-31", null);

    @SuppressWarnings("unchecked")
    @Test
    void shouldRouteAllStatsToSlowPathWhenResultSourcesPresent() throws Exception {
        DistributionServiceImpl service = newService();
        QueryEngine queryEngine = getField(service, "queryEngine");
        TagFormRouter tagFormRouter = getField(service, "tagFormRouter");
        TaggingQueryBuilder taggingQueryBuilder = getField(service, "taggingQueryBuilder");
        TagStatRepository tagStatRepository = getField(service, "tagStatRepository");
        ClipRepository clipRepository = getField(service, "clipRepository");
        when(queryEngine.intersectClipIds(any(), any(), any(), any())).thenReturn(List.of("c1", "c2"));
        when(tagFormRouter.route(any())).thenReturn(new TagQueryForm(
                TagFormRouter.QueryForm.CLIP_ONLY, List.of(), List.of(), List.of(),
                TargetIdPredicate.NONE, List.of(), List.of(), List.of(), null, null));
        when(taggingQueryBuilder.convertForStats(any(), any(), any(), any(), any(), anyInt(), any(), any()))
                .thenReturn(new TagSearchQuery("stats", null, null, null, null, 0,
                        List.of("c1", "c2"), "tag_code", null, List.of(TaggingQueryBuilder.DUAL_COLUMN_SEPARATOR),
                        "20260101", "20260131", null, null, null, null, null, null, null, null, null, null,
                        null, List.of("AI")));
        when(tagStatRepository.tagSearchStats(any(), any())).thenReturn(List.of());
        when(clipRepository.selectTimeDistribution(any(), any(), any())).thenReturn(List.of());
        when(clipRepository.selectQualityDistribution(any(), any())).thenReturn(List.of());

        DistributionReqVO request = request(null);
        request.setResultSources(List.of("AI"));
        AllDistributionRespVO response = service.allDistributions(request);

        // 人群收窄：intersect 携带 resultSources，四个统计与 total 共用同一收窄交集（total = 交集数）
        ArgumentCaptor<List<String>> sourcesCaptor = ArgumentCaptor.forClass(List.class);
        verify(queryEngine).intersectClipIds(any(), any(), any(), sourcesCaptor.capture());
        assertEquals(List.of("AI"), sourcesCaptor.getValue());
        assertEquals(2L, response.getTotal());

        // dist-tag 回退慢路径：不走数仓快查，stats 查询携带 resultSources（tag 行按来源过滤）
        verify(taggingQueryBuilder).convertForStats(any(), any(), any(), any(), any(), anyInt(), any(),
                eq(List.of("AI")));
        verify(tagStatRepository).tagSearchStats(any(), any());
        verify(tagStatRepository, never()).tagSearchStatsWarehouse(any(), any());

        // time / quality 共用同一份收窄 clipIds（慢路径下推）
        verify(clipRepository).selectTimeDistribution(any(), any(), eq(List.of("c1", "c2")));
        verify(clipRepository).selectQualityDistribution(any(), eq(List.of("c1", "c2")));
    }

    @SuppressWarnings("unchecked")
    @Test
    void shouldPassResultSourcesToSlowPathStatsQuery() throws Exception {
        DistributionServiceImpl service = newService();
        QueryEngine queryEngine = getField(service, "queryEngine");
        TagFormRouter tagFormRouter = getField(service, "tagFormRouter");
        TaggingQueryBuilder taggingQueryBuilder = getField(service, "taggingQueryBuilder");
        TagStatRepository tagStatRepository = getField(service, "tagStatRepository");
        List<ConditionGroupReqVO> tagFilter = List.of(ConditionGroupReqVO.of(
                ConditionLogicEnum.AND, List.of(), List.of()));
        when(queryEngine.intersectClipIds(any(), any(), any(), any())).thenReturn(List.of("c1"));
        when(tagFormRouter.route(any())).thenReturn(new TagQueryForm(
                TagFormRouter.QueryForm.CLIP_ONLY, List.of(), List.of(), List.of(),
                TargetIdPredicate.NONE, List.of(), List.of(), List.of(), null, null));
        when(taggingQueryBuilder.convertForStats(any(), any(), any(), any(), any(), anyInt(), any(), any()))
                .thenReturn(new TagSearchQuery("stats", null, null, null, null, 0,
                        List.of("c1"), "tag_code", null, List.of(TaggingQueryBuilder.DUAL_COLUMN_SEPARATOR),
                        "20260101", "20260131", null, null, null, null, null, null, null, null, null, null,
                        null, List.of("AI")));
        when(tagStatRepository.tagSearchStats(any(), any())).thenReturn(List.of());

        DistributionReqVO request = request(tagFilter);
        request.setResultSources(List.of("AI"));
        service.tagDistribution(request);

        ArgumentCaptor<List<String>> sourcesCaptor = ArgumentCaptor.forClass(List.class);
        verify(queryEngine).intersectClipIds(any(), any(), eq(tagFilter), sourcesCaptor.capture());
        assertEquals(List.of("AI"), sourcesCaptor.getValue());

        // 慢路径 stats 查询携带 resultSources，统计 SQL 按来源过滤 tag 行（与快路径数仓直查同口径）
        verify(taggingQueryBuilder).convertForStats(any(), any(), any(), any(), any(), anyInt(), any(),
                eq(List.of("AI")));
        ArgumentCaptor<TagSearchQuery> statsCaptor = ArgumentCaptor.forClass(TagSearchQuery.class);
        verify(tagStatRepository).tagSearchStats(statsCaptor.capture(), any());
        assertEquals(List.of("AI"), statsCaptor.getValue().resultSources());
    }

    @Test
    void shouldPushNormalizedClipNosToWarehouseFastPath() throws Exception {
        DistributionServiceImpl service = newService();
        QueryEngine queryEngine = getField(service, "queryEngine");
        TagStatRepository tagStatRepository = getField(service, "tagStatRepository");
        ClipRepository clipRepository = getField(service, "clipRepository");
        when(tagStatRepository.tagSearchStatsWarehouse(any(), any())).thenReturn(List.of());
        when(clipRepository.selectCountByConditions(any(), any())).thenReturn(5L);
        when(clipRepository.selectTimeDistribution(any(), any(), any())).thenReturn(List.of());
        when(clipRepository.selectQualityDistribution(any(), any())).thenReturn(List.of());

        DistributionReqVO request = request(null);
        MetadataFilterReqVO filter = new MetadataFilterReqVO();
        filter.setClipNos(new ArrayList<>(Arrays.asList(" c1 ", "", null, "c1", "c2")));
        request.setMetadataFilter(filter);
        service.allDistributions(request);

        // 无来源过滤：clipNos（trim/去空/去重）随数仓快查下推，不调 intersect（time/quality 直查、tag 快查）
        verify(queryEngine, never()).intersectClipIds(any(), any(), any(), any());
        ArgumentCaptor<TagStatWarehouseQuery> queryCaptor = ArgumentCaptor.forClass(TagStatWarehouseQuery.class);
        verify(tagStatRepository).tagSearchStatsWarehouse(queryCaptor.capture(), any());
        assertEquals(List.of("c1", "c2"), queryCaptor.getValue().getClipNos());
        // 分母取 clip 表按同条件 COUNT
        verify(clipRepository).selectCountByConditions(any(), any());
    }

    @Test
    void shouldResolveClipIdsForTagSlowPathWhenTimeQualityDirect() throws Exception {
        DistributionServiceImpl service = newService();
        QueryEngine queryEngine = getField(service, "queryEngine");
        TagFormRouter tagFormRouter = getField(service, "tagFormRouter");
        TaggingQueryBuilder taggingQueryBuilder = getField(service, "taggingQueryBuilder");
        TagStatRepository tagStatRepository = getField(service, "tagStatRepository");
        ClipRepository clipRepository = getField(service, "clipRepository");
        // 门禁用真实实现：mock 默认放行 hasWarehouseUnexpressibleFilter，测不出 direct && tagSlow
        setField(service, "queryPlanBuilder", new QueryPlanBuilder());
        when(queryEngine.intersectClipIds(any(), any(), any(), any())).thenReturn(List.of("c1"));
        when(tagFormRouter.route(any())).thenReturn(new TagQueryForm(
                TagFormRouter.QueryForm.CLIP_ONLY, List.of(), List.of(), List.of(),
                TargetIdPredicate.NONE, List.of(), List.of(), List.of(), null, null));
        when(taggingQueryBuilder.convertForStats(any(), any(), any(), any(), any(), anyInt(), any(), any()))
                .thenReturn(new TagSearchQuery("stats", null, null, null, null, 0,
                        List.of("c1"), "tag_code", null, List.of(TaggingQueryBuilder.DUAL_COLUMN_SEPARATOR),
                        "20260101", "20260131", null, null, null, null, null, null, null, null, null, null,
                        null, null));
        when(tagStatRepository.tagSearchStats(any(), any())).thenReturn(List.of());
        when(clipRepository.selectTimeDistribution(any(), any(), any())).thenReturn(List.of());
        when(clipRepository.selectQualityDistribution(any(), any())).thenReturn(List.of());

        // qualityStatus：分布 SQL 可表达（time/quality 直查）但数仓不可表达（dist-tag 走交集）→ direct && tagSlow
        DistributionReqVO request = request(null);
        MetadataFilterReqVO filter = new MetadataFilterReqVO();
        filter.setQualityStatus(QualityStatusEnum.PASS);
        request.setMetadataFilter(filter);
        service.allDistributions(request);

        // dist-tag 慢路径必须拿到 intersect 解析的 clipIds（不能是 null），且来源口径为空（未传）
        ArgumentCaptor<List<String>> sourcesCaptor = ArgumentCaptor.forClass(List.class);
        verify(queryEngine).intersectClipIds(any(), any(), any(), sourcesCaptor.capture());
        assertNull(sourcesCaptor.getValue());
        verify(tagStatRepository).tagSearchStats(any(), any());
        // dist-time / dist-quality 仍走直查（空 clipIds 下推）
        verify(clipRepository).selectTimeDistribution(any(), any(), eq(List.of()));
        verify(clipRepository).selectQualityDistribution(any(), eq(List.of()));
    }

    private static DistributionReqVO request(List<ConditionGroupReqVO> tagFilter) {
        DistributionReqVO request = new DistributionReqVO();
        request.setCollectTime(COLLECT_TIME);
        request.setTagFilter(tagFilter);
        return request;
    }

    @SuppressWarnings("unchecked")
    private static <T> T getField(DistributionServiceImpl service, String name) throws Exception {
        Field field = DistributionServiceImpl.class.getDeclaredField(name);
        field.setAccessible(true);
        return (T) field.get(service);
    }

    @SuppressWarnings("unchecked")
    private static DistributionServiceImpl newService() throws Exception {
        DistributionServiceImpl service = new DistributionServiceImpl();

        QueryExecutor queryExecutor = mock(QueryExecutor.class);
        when(queryExecutor.executeGuardedParallel(anyMap())).thenAnswer(invocation -> {
            Map<String, Supplier<Object>> tasks = invocation.getArgument(0);
            Map<String, GuardedResult<Object>> results = new LinkedHashMap<>();
            tasks.forEach((name, supplier) -> results.put(name, GuardedResult.ok(supplier.get())));
            return results;
        });
        setField(service, "queryExecutor", queryExecutor);
        setField(service, "queryEngine", mock(QueryEngine.class));
        setField(service, "queryPlanBuilder", mock(QueryPlanBuilder.class));
        setField(service, "clipRepository", mock(ClipRepository.class));
        setField(service, "tagStatRepository", mock(TagStatRepository.class));
        setField(service, "tagStatCategoryTagRegistry", mock(TagStatCategoryTagRegistry.class));
        setField(service, "taggingQueryBuilder", mock(TaggingQueryBuilder.class));
        setField(service, "tagFormRouter", mock(TagFormRouter.class));

        DtRangeResolver dtRangeResolver = mock(DtRangeResolver.class);
        when(dtRangeResolver.resolve(any())).thenReturn(new DtRange("20260101", "20260131"));
        when(dtRangeResolver.materialize(any(), any(LocalDate.class))).thenReturn(COLLECT_TIME);
        setField(service, "dtRangeResolver", dtRangeResolver);

        setField(service, "distributionProperties", new DistributionProperties());
        return service;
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

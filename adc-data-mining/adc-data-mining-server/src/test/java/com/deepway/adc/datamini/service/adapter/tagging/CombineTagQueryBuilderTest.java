package com.deepway.adc.datamini.service.adapter.tagging;

import com.deepway.adc.datamini.config.QueryEngineProperties;
import com.deepway.adc.datamini.config.SelectDbSchemaProperties;
import com.deepway.adc.datamini.config.TagScopeProperties;
import com.deepway.adc.datamini.controller.vo.clip.ConditionGroupReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ConditionReqVO;
import com.deepway.adc.datamini.controller.vo.clip.DatasetRefReqVO;
import com.deepway.adc.datamini.controller.vo.clip.GtPreheatStatusConditionReqVO;
import com.deepway.adc.datamini.controller.vo.clip.MetadataFilterReqVO;
import com.deepway.adc.datamini.controller.vo.clip.PageReqVO;
import com.deepway.adc.datamini.controller.vo.clip.TimeRangeReqVO;
import com.deepway.adc.datamini.enums.ConditionLogicEnum;
import com.deepway.adc.datamini.enums.ConditionOperatorEnum;
import com.deepway.adc.datamini.enums.ConditionValueTypeEnum;
import com.deepway.adc.datamini.enums.DirectionEnum;
import com.deepway.adc.datamini.enums.TagTableModeEnum;
import com.deepway.adc.datamini.framework.exception.ConditionValueInvalidException;
import com.deepway.adc.datamini.dal.mapper.selectdb.TagSearchMapper;
import com.deepway.adc.datamini.dal.mapper.selectdb.dto.TagClipRow;
import com.deepway.adc.datamini.repository.query.tag.TagSearchQuery;
import com.deepway.adc.datamini.repository.selectdb.TagSearchRepository;
import com.deepway.adc.datamini.service.adapter.impl.TaggingSourceAdapter;
import com.deepway.adc.datamini.service.adapter.tagging.DtRangeResolver.DtRange;
import com.deepway.adc.datamini.service.adapter.tagging.TagFormRouter.RowDomainGroup;
import com.deepway.adc.datamini.service.adapter.tagging.TagFormRouter.TargetIdPredicate;
import com.deepway.adc.datamini.service.dto.query.QueryContext;
import com.deepway.adc.datamini.service.dto.query.SourceQueryResult;
import com.deepway.adc.datamini.service.dto.query.TagScope;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.io.InputStream;
import java.lang.reflect.Field;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Properties;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * v_tag_result_combine / v_tag_result_retrieval 策略渲染：单列 tags 的 ARRAY_CONTAINS / ARRAY_FILTER 叶子、
 * clip_start_date 时间范围、行域结构复用与适配器经策略选择器下发。
 */
class CombineTagQueryBuilderTest {

    private static final DtRange DT_RANGE = new DtRange("20260101", "20260131");
    private static final String HEAD = "SELECT DISTINCT clip_id FROM dws.v_tag_result_retrieval"
            + " WHERE clip_start_date BETWEEN #{query.dtStart} AND #{query.dtEnd}";
    private static final String SPEED_ARRAY = "CAST(tags['tag_ego_speed'] AS ARRAY<DOUBLE>)";

    private CombineTagQueryBuilder builder;
    private TagFormRouter tagFormRouter;
    private TagScopeProperties tagScopeProperties;

    @BeforeEach
    void setUp() throws Exception {
        Map<String, EnumSet<TagScope>> scopeMap = new LinkedHashMap<>();
        scopeMap.put("tag_ego_speed", EnumSet.of(TagScope.FRAME));
        scopeMap.put("tag_ego_weather", EnumSet.of(TagScope.EGO));
        scopeMap.put("tag_road_marking", EnumSet.of(TagScope.EGO));
        scopeMap.put("tag_participant_type_vehicle", EnumSet.of(TagScope.TARGET));
        scopeMap.put("tag_participant_position", EnumSet.of(TagScope.TARGET));

        tagScopeProperties = new TagScopeProperties();
        tagFormRouter = new TagFormRouter();
        setField(tagFormRouter, "tagScopeRegistry", new StubTagScopeRegistry(scopeMap));
        setField(tagFormRouter, "tagScopeProperties", tagScopeProperties);

        builder = new CombineTagQueryBuilder();
        SelectDbSchemaProperties schemaProperties = new SelectDbSchemaProperties();
        schemaProperties.setDws("dws");
        setField(builder, "selectDbSchemaProperties", schemaProperties);
        setField(builder, "tagFormRouter", tagFormRouter);
        setField(builder, "tagScopeProperties", tagScopeProperties);
        builder.initTableNames();
    }

    @Test
    void shouldRenderStringLeafAsArrayContainsWithClipStartDateRange() {
        TagSearchQuery query = renderEgo(eq("tag_road_marking", "单虚线"));

        assertEquals(HEAD + " AND ((ARRAY_CONTAINS(CAST(tags['tag_road_marking']"
                + " AS ARRAY<STRING>), #{query.tagValues[0]})))", query.tagWhereClause());
        assertEquals(List.of("单虚线"), query.tagValues());
        assertEquals("2026-01-01", query.dtStart());
        assertEquals("2026-01-31", query.dtEnd());
    }

    /**
     * dataset 预热状态过滤：完整 SELECT 路径在 dataset 子查询内追加 item_type='CLIP'、
     * preheat_status IN 与 gt_preheat_status JSON 条件（项间 OR），绑定值按渲染顺序追加至 tagValues 尾部。
     */
    @Test
    void shouldRenderPreheatStatusFiltersInDatasetSubquery() {
        DatasetRefReqVO dataset = new DatasetRefReqVO();
        dataset.setDatasetId(1L);
        dataset.setVersionId(2L);
        dataset.setClipPreheatStatusList(List.of("PENDING", "RUNNING"));
        GtPreheatStatusConditionReqVO gtOcc = new GtPreheatStatusConditionReqVO();
        gtOcc.setLabelType("occ");
        gtOcc.setStatuses(List.of("RUNNING"));
        GtPreheatStatusConditionReqVO gtOd = new GtPreheatStatusConditionReqVO();
        gtOd.setLabelType("od");
        gtOd.setStatuses(List.of("PENDING", "FAILED"));
        dataset.setGtPreheatStatusList(List.of(gtOcc, gtOd));

        TagSearchQuery query = builder.convertForUnified(
                List.of(new RowDomainGroup(TargetIdPredicate.IS_NULL, group(eq("tag_road_marking", "单虚线")))),
                null, DirectionEnum.NEXT, false, 20, 0, DT_RANGE, dataset);

        String clause = query.tagWhereClause();
        assertTrue(clause.startsWith(HEAD
                + " AND clip_id IN (SELECT item_no FROM dws.`ads_dm_dataset_item` WHERE dataset_id = #{query.datasetId}"
                + " AND version_id = #{query.versionId} AND item_type = 'CLIP'"), clause);
        assertTrue(clause.contains(" AND preheat_status IN (#{query.tagValues[1]}, #{query.tagValues[2]})"), clause);
        assertTrue(clause.contains(" AND (get_json_string(gt_preheat_status, CONCAT('$.', #{query.tagValues[3]}, '.status'))"
                + " IN (#{query.tagValues[4]})"
                + " OR get_json_string(gt_preheat_status, CONCAT('$.', #{query.tagValues[5]}, '.status'))"
                + " IN (#{query.tagValues[6]}, #{query.tagValues[7]}))"), clause);
        // 绑定值顺序：tag 条件 1 个 + clip 预热 2 个 + GT 项（labelType 与 statuses 依次）
        assertEquals(List.of("单虚线", "PENDING", "RUNNING", "occ", "RUNNING", "od", "PENDING", "FAILED"),
                query.tagValues());
    }

    @Test
    void shouldSkipPreheatStatusFiltersWhenDatasetMissing() {
        TagSearchQuery query = renderEgo(eq("tag_road_marking", "单虚线"));

        assertFalse(query.tagWhereClause().contains("ads_dm_dataset_item"), query.tagWhereClause());
        assertFalse(query.tagWhereClause().contains("preheat_status"), query.tagWhereClause());
    }

    @Test
    void shouldRenderNumericRangeAsArrayFilter() {
        TagSearchQuery query = renderEgo(leaf("tag_ego_speed", ConditionOperatorEnum.BETWEEN,
                ConditionValueTypeEnum.NUMBER, List.of(12, 15)));

        assertEquals(HEAD + " AND ((ARRAY_SIZE(ARRAY_FILTER(x -> x >= #{query.tagValues[0]}"
                + " AND x <= #{query.tagValues[1]}, " + SPEED_ARRAY + ")) > 0))", query.tagWhereClause());
        assertEquals(List.of(12.0, 15.0), query.tagValues());
    }

    @Test
    void shouldRenderOpenBoundsAndSingleComparisons() {
        Map<String, Object> openRange = new LinkedHashMap<>();
        openRange.put("min", 1);
        openRange.put("max", 10);
        openRange.put("minInclusive", false);
        openRange.put("maxInclusive", false);
        assertLeaf(leaf("tag_ego_speed", ConditionOperatorEnum.BETWEEN, ConditionValueTypeEnum.NUMBER, openRange),
                "ARRAY_SIZE(ARRAY_FILTER(x -> x > #{query.tagValues[0]} AND x < #{query.tagValues[1]}, "
                        + SPEED_ARRAY + ")) > 0", List.of(1.0, 10.0));
        assertLeaf(leaf("tag_ego_speed", ConditionOperatorEnum.GTE, ConditionValueTypeEnum.INT, "30"),
                "ARRAY_SIZE(ARRAY_FILTER(x -> x >= #{query.tagValues[0]}, " + SPEED_ARRAY + ")) > 0", List.of(30.0));
        assertLeaf(leaf("tag_ego_speed", ConditionOperatorEnum.LT, null, 5),
                "ARRAY_SIZE(ARRAY_FILTER(x -> x < #{query.tagValues[0]}, " + SPEED_ARRAY + ")) > 0", List.of(5.0));
    }

    @Test
    void shouldRenderMembershipOperators() {
        String marking = "CAST(tags['tag_road_marking'] AS ARRAY<STRING>)";
        assertLeaf(leaf("tag_road_marking", ConditionOperatorEnum.IN, ConditionValueTypeEnum.STRING, List.of("a", "b")),
                "(ARRAY_CONTAINS(" + marking + ", #{query.tagValues[0]}) OR ARRAY_CONTAINS(" + marking
                        + ", #{query.tagValues[1]}))", List.of("a", "b"));
        assertLeaf(leaf("tag_road_marking", ConditionOperatorEnum.NOT_IN, ConditionValueTypeEnum.STRING, List.of("a")),
                "(tags['tag_road_marking'] IS NULL OR NOT ARRAY_CONTAINS(" + marking + ", #{query.tagValues[0]}))",
                List.of("a"));
        assertLeaf(leaf("tag_road_marking", ConditionOperatorEnum.EXISTS, null, null),
                "tags['tag_road_marking'] IS NOT NULL", null);
        assertLeaf(leaf("tag_road_marking", ConditionOperatorEnum.EQ, ConditionValueTypeEnum.BOOLEAN, "true"),
                "ARRAY_CONTAINS(CAST(tags['tag_road_marking'] AS ARRAY<BOOLEAN>), #{query.tagValues[0]})",
                List.of(true));
    }

    @Test
    void shouldSkipUnrenderableLeavesAndFailClosedOnInvalidRange() {
        assertNull(renderEgo(leaf("tag_road_marking", ConditionOperatorEnum.GT,
                ConditionValueTypeEnum.STRING, "x")).tagWhereClause());
        assertNull(renderEgo(leaf("tag_road_marking", ConditionOperatorEnum.IN,
                ConditionValueTypeEnum.STRING, "x")).tagWhereClause());
        assertNull(renderEgo(leaf("tag_road_marking", ConditionOperatorEnum.LIKE,
                ConditionValueTypeEnum.STRING, "x")).tagWhereClause());

        ConditionValueInvalidException ex = assertThrows(ConditionValueInvalidException.class,
                () -> renderEgo(leaf("tag_ego_speed", ConditionOperatorEnum.BETWEEN,
                        ConditionValueTypeEnum.NUMBER, List.of(15, 12))));
        assertTrue(ex.getMessage().startsWith("tag_ego_speed 的 "), ex.getMessage());
    }

    @Test
    void shouldRequireTimeRange() {
        assertThrows(IllegalStateException.class, () -> builder.convertForUnified(
                List.of(new RowDomainGroup(TargetIdPredicate.IS_NULL, group(eq("tag_road_marking", "a")))),
                null, DirectionEnum.NEXT, false, 20, 0, null, null));
    }

    @Test
    void shouldIntersectRowDomainsAcrossRows() {
        TagSearchQuery query = renderThroughNormalization(List.of(
                group(eq("tag_ego_weather", "晴天")), group(eq("tag_participant_type_vehicle", "小型车"))));

        String weather = "ARRAY_CONTAINS(CAST(tags['tag_ego_weather'] AS ARRAY<STRING>), #{query.tagValues[0]})";
        String vehicle = "ARRAY_CONTAINS(CAST(tags['tag_participant_type_vehicle'] AS ARRAY<STRING>),"
                + " #{query.tagValues[1]})";
        String egoRow = "(" + weather + ")";
        String targetRow = "(" + vehicle + ")";
        assertEquals("SELECT clip_id FROM dws.v_tag_result_retrieval"
                + " WHERE clip_start_date BETWEEN #{query.dtStart} AND #{query.dtEnd}"
                + " AND (" + egoRow + " OR " + targetRow + ") GROUP BY clip_id HAVING"
                + " SUM(CASE WHEN " + egoRow + " THEN 1 ELSE 0 END) > 0"
                + " AND SUM(CASE WHEN " + targetRow + " THEN 1 ELSE 0 END) > 0", query.tagWhereClause());
        assertEquals(List.of("晴天", "小型车"), query.tagValues());
    }

    @Test
    void shouldWrapBlockBooleanClauseAsFullSelectAndBindInMapper() throws Exception {
        tagScopeProperties.setCrossDomainOrEnabled(true);
        ConditionGroupReqVO weather = group(eq("tag_ego_weather", "晴天"));
        ConditionGroupReqVO vehicle = group(eq("tag_participant_type_vehicle", "小型车"));
        vehicle.setJoiner(ConditionLogicEnum.OR);

        TagSearchQuery query = renderThroughNormalization(List.of(weather, vehicle));

        String clause = query.tagWhereClause();
        assertTrue(clause.startsWith(HEAD + " AND (clip_id IN ("), clause);
        assertTrue(clause.contains(" UNION "), clause);
        assertFalse(clause.contains("v_tag_result_frame"), clause);
        for (String statement : List.of("tagSearchClipCombine", "tagSearchCountCombine")) {
            BoundSql sql = mapperSql(statement, query);
            assertFalse(sql.getSql().contains("v_tag_result_frame"), sql.getSql());
            List<String> properties = sql.getParameterMappings().stream().map(p -> p.getProperty()).toList();
            assertTrue(properties.contains("query.dtStart"), properties.toString());
            assertTrue(properties.contains("query.dtEnd"), properties.toString());
            assertTrue(properties.contains("query.tagValues[1]"), properties.toString());
        }
    }

    @Test
    void shouldRenderClipNoFilterAsLikeOrExactEquality() {
        // 模糊：非完整编号 → LIKE '%…%'
        TagSearchQuery fuzzy = builder.convertForUnified(
                null, List.of(new RowDomainGroup(TargetIdPredicate.IS_NULL, group(eq("tag_road_marking", "单虚线")))),
                null, DirectionEnum.NEXT, false, 20, 0, DT_RANGE, null, "E2520_0038", false);
        assertTrue(fuzzy.tagWhereClause().startsWith(
                HEAD + " AND clip_id LIKE CONCAT('%', #{query.clipNoFilter}, '%') AND ((ARRAY_CONTAINS"),
                fuzzy.tagWhereClause());
        assertEquals("E2520_0038", fuzzy.clipNoFilter());
        assertFalse(fuzzy.clipNoExact());

        // 精确：长度=60（完整 clip_id）→ 等值，不再 LIKE
        String fullClipId = "c".repeat(60);
        TagSearchQuery exact = builder.convertForUnified(
                null, List.of(new RowDomainGroup(TargetIdPredicate.IS_NULL, group(eq("tag_road_marking", "单虚线")))),
                null, DirectionEnum.NEXT, false, 20, 0, DT_RANGE, null, fullClipId, true);
        assertTrue(exact.tagWhereClause().startsWith(
                HEAD + " AND clip_id = #{query.clipNoFilter} AND ((ARRAY_CONTAINS"), exact.tagWhereClause());
        assertFalse(exact.tagWhereClause().contains("LIKE"), exact.tagWhereClause());
        assertEquals(fullClipId, exact.clipNoFilter());
        assertTrue(exact.clipNoExact());
    }

    @Test
    void shouldThreadClipNoFromMetadataFilterIntoPageAndCount() throws Exception {
        TagTableQueryStrategyResolver resolver =
                new TagTableQueryStrategyResolver(List.of(builder), TagTableModeEnum.COMBINE);
        TagSearchMapper mapper = mock(TagSearchMapper.class);
        when(mapper.tagSearchClipCombine(any())).thenReturn(List.of());
        when(mapper.tagSearchCountCombine(any())).thenReturn(3L);
        TagSearchRepository repository = new TagSearchRepository();
        setField(repository, "tagSearchMapper", mapper);
        setField(builder, "tagSearchRepository", repository);
        TaggingSourceAdapter adapter = new TaggingSourceAdapter();
        setField(adapter, "tagTableQueryStrategyResolver", resolver);
        setField(adapter, "tagFormRouter", tagFormRouter);
        setField(adapter, "tagFilterFolder", new TagFilterFolder());
        setField(adapter, "dtRangeResolver", new DtRangeResolver());
        setField(adapter, "queryEngineProperties", new QueryEngineProperties());
        MetadataFilterReqVO filter = new MetadataFilterReqVO();
        filter.setClipNo("  E2520_0038  ");
        QueryContext context = new QueryContext("test", new TimeRangeReqVO("2026-01-01", "2026-01-31", null),
                null, filter, List.of(group(eq("tag_road_marking", "单虚线"))), null, new PageReqVO(1, 20),
                null, null, DirectionEnum.NEXT);

        SourceQueryResult result = adapter.queryUnified(context);

        assertEquals(3L, result.totalCount());
        ArgumentCaptor<TagSearchQuery> page = ArgumentCaptor.forClass(TagSearchQuery.class);
        ArgumentCaptor<TagSearchQuery> count = ArgumentCaptor.forClass(TagSearchQuery.class);
        verify(mapper).tagSearchClipCombine(page.capture());
        verify(mapper).tagSearchCountCombine(count.capture());
        verifyNoMoreInteractions(mapper);
        // trim 后下推，长度≠60 走 LIKE；分页与 count 同条件（count 无游标）
        assertEquals("E2520_0038", page.getValue().clipNoFilter());
        assertFalse(page.getValue().clipNoExact());
        assertTrue(page.getValue().tagWhereClause().contains(
                "AND clip_id LIKE CONCAT('%', #{query.clipNoFilter}, '%')"), page.getValue().tagWhereClause());
        assertEquals("E2520_0038", count.getValue().clipNoFilter());
        assertNull(count.getValue().cursor());
    }

    @Test
    void shouldRouteAdapterQueriesThroughConfiguredStrategy() throws Exception {
        TaggingQueryBuilder frameBuilder = new TaggingQueryBuilder();
        TagTableQueryStrategyResolver resolver =
                new TagTableQueryStrategyResolver(List.of(frameBuilder, builder), TagTableModeEnum.COMBINE);
        assertSame(builder, resolver.current());
        assertSame(frameBuilder, resolver.get(TagTableModeEnum.FRAME));

        TagClipRow first = new TagClipRow();
        first.setClipId("clip-101");
        TagClipRow last = new TagClipRow();
        last.setClipId("clip-102");
        for (DirectionEnum direction : List.of(DirectionEnum.NEXT, DirectionEnum.PREV)) {
            TagSearchMapper mapper = mock(TagSearchMapper.class);
            when(mapper.tagSearchClipCombine(any())).thenReturn(direction == DirectionEnum.PREV
                    ? List.of(last, first) : List.of(first, last));
            when(mapper.tagSearchCountCombine(any())).thenReturn(3L);
            TagSearchRepository repository = new TagSearchRepository();
            setField(repository, "tagSearchMapper", mapper);
            setField(builder, "tagSearchRepository", repository);
            TaggingSourceAdapter adapter = new TaggingSourceAdapter();
            setField(adapter, "tagTableQueryStrategyResolver", resolver);
            setField(adapter, "tagFormRouter", tagFormRouter);
            setField(adapter, "tagFilterFolder", new TagFilterFolder());
            setField(adapter, "dtRangeResolver", new DtRangeResolver());
            setField(adapter, "queryEngineProperties", new QueryEngineProperties());
            QueryContext context = new QueryContext("test", new TimeRangeReqVO("2026-01-01", "2026-01-31", null),
                    null, null, List.of(group(eq("tag_road_marking", "单虚线"))), null, new PageReqVO(1, 20),
                    null, "clip-100", direction);

            SourceQueryResult result = adapter.queryUnified(context);
            assertEquals(3L, result.totalCount());
            assertEquals(List.of("clip-101", "clip-102"), result.clipIds());
            ArgumentCaptor<TagSearchQuery> page = ArgumentCaptor.forClass(TagSearchQuery.class);
            ArgumentCaptor<TagSearchQuery> count = ArgumentCaptor.forClass(TagSearchQuery.class);
            verify(mapper).tagSearchClipCombine(page.capture());
            verify(mapper).tagSearchCountCombine(count.capture());
            verifyNoMoreInteractions(mapper);
            String op = direction == DirectionEnum.PREV ? "<" : ">";
            assertTrue(page.getValue().tagWhereClause().startsWith(HEAD + " AND clip_id " + op + " #{query.cursor}"),
                    page.getValue().tagWhereClause());
            assertTrue(count.getValue().tagWhereClause().startsWith(HEAD + " AND ("),
                    count.getValue().tagWhereClause());
            assertEquals(30, page.getValue().limit());
            assertNull(count.getValue().cursor());
            assertEquals(0, count.getValue().limit());
            for (TagSearchQuery query : List.of(page.getValue(), count.getValue())) {
                assertEquals("2026-01-01", query.dtStart());
                assertEquals("2026-01-31", query.dtEnd());
                assertEquals(List.of("单虚线"), query.tagValues());
            }
            BoundSql pageSql = mapperSql("tagSearchClipCombine", page.getValue());
            assertTrue(pageSql.getSql().contains(direction == DirectionEnum.PREV
                    ? "ORDER BY clip_id DESC" : "ORDER BY clip_id ASC"), pageSql.getSql());
            assertTrue(pageSql.getSql().contains("LIMIT ?"), pageSql.getSql());
            BoundSql countSql = mapperSql("tagSearchCountCombine", count.getValue());
            assertFalse(countSql.getSql().contains("ORDER BY"), countSql.getSql());
            assertFalse(countSql.getSql().contains("LIMIT"), countSql.getSql());
            assertFalse(countSql.getParameterMappings().stream().anyMatch(p -> p.getProperty().equals("query.cursor")));
        }
    }

    @Test
    void shouldNotExecuteWithoutRenderableTags() throws Exception {
        TagSearchMapper mapper = mock(TagSearchMapper.class);
        TagSearchRepository repository = new TagSearchRepository();
        setField(repository, "tagSearchMapper", mapper);
        setField(builder, "tagSearchRepository", repository);
        TaggingSourceAdapter adapter = new TaggingSourceAdapter();
        setField(adapter, "tagTableQueryStrategyResolver",
                new TagTableQueryStrategyResolver(List.of(builder), TagTableModeEnum.COMBINE));
        setField(adapter, "tagFormRouter", tagFormRouter);
        setField(adapter, "tagFilterFolder", new TagFilterFolder());
        setField(adapter, "dtRangeResolver", new DtRangeResolver());
        setField(adapter, "queryEngineProperties", new QueryEngineProperties());
        for (List<ConditionGroupReqVO> filters : List.of(List.<ConditionGroupReqVO>of(),
                List.of(group(leaf("tag_road_marking", ConditionOperatorEnum.LIKE, ConditionValueTypeEnum.STRING, "x"))))) {
            QueryContext context = new QueryContext("test", new TimeRangeReqVO("2026-01-01", "2026-01-31", null),
                    null, null, filters, null, new PageReqVO(1, 20), null, null, DirectionEnum.NEXT);
            assertEquals(SourceQueryResult.empty(0), adapter.queryUnified(context));
        }
        verifyNoInteractions(mapper);
    }

    @Test
    void shouldFailClosedInCombineMapperWhenTagClauseIsMissing() throws Exception {
        TagSearchQuery missingTag = builder.convertForUnified(List.of(),
                null, DirectionEnum.NEXT, false, 20, 0, DT_RANGE, null);
        for (TagSearchQuery query : List.of(missingTag,
                new TagSearchQuery("tag_only", "", null, null, 20, 0, null, null, null, null,
                        "2026-01-01", "2026-01-31", null, false, null, null, null, null, null, null, null, null, null, null),
                new TagSearchQuery("tag_only", "   ", null, null, 20, 0, null, null, null, null,
                        "2026-01-01", "2026-01-31", null, false, null, null, null, null, null, null, null, null, null, null))) {
            for (String statement : List.of("tagSearchClipCombine", "tagSearchCountCombine")) {
                BoundSql sql = mapperSql(statement, query);
                assertTrue(sql.getSql().contains("v_tag_result_retrieval WHERE 1=0"), sql.getSql());
                assertFalse(sql.getSql().contains("v_tag_result_frame"), sql.getSql());
                assertFalse(sql.getParameterMappings().stream().anyMatch(p -> p.getProperty().startsWith("query.tagValues")));
            }
        }
    }

    @Test
    void shouldRejectMissingOrDuplicatedStrategies() {
        assertThrows(IllegalStateException.class,
                () -> new TagTableQueryStrategyResolver(List.of(builder), TagTableModeEnum.FRAME));
        assertThrows(IllegalStateException.class,
                () -> new TagTableQueryStrategyResolver(List.of(builder, new CombineTagQueryBuilder()),
                        TagTableModeEnum.COMBINE));
    }

    // ==================== EGO 多条件 clip 级跨行求交 ====================

    @Test
    void shouldRenderMultiEgoConditionsAsClipLevelIntersection() {
        ConditionGroupReqVO egoGroup = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(eq("tag_ego_weather", "晴天"), eq("tag_road_marking", "单虚线")), List.of());

        TagSearchQuery query = builder.convertForUnified(
                List.of(new RowDomainGroup(TargetIdPredicate.IS_NULL, egoGroup)),
                null, DirectionEnum.NEXT, false, 20, 0, DT_RANGE, null);

        String clause = query.tagWhereClause();
        String weather = "ARRAY_CONTAINS(CAST(tags['tag_ego_weather'] AS ARRAY<STRING>), #{query.tagValues[0]})";
        String marking = "ARRAY_CONTAINS(CAST(tags['tag_road_marking'] AS ARRAY<STRING>), #{query.tagValues[1]})";
        // WHERE 预过滤：OR 连接
        assertTrue(clause.contains("(" + weather + " OR " + marking + ")"), clause);
        // HAVING：每条件独立 SUM 断言，AND 连接
        assertTrue(clause.contains("GROUP BY clip_id HAVING ("
                + "SUM(CASE WHEN " + weather + " THEN 1 ELSE 0 END) > 0"
                + " AND SUM(CASE WHEN " + marking + " THEN 1 ELSE 0 END) > 0)"), clause);
        assertEquals(List.of("晴天", "单虚线"), query.tagValues());
    }

    @Test
    void shouldRenderMultiEgoWithTargetAsClipLevelIntersection() {
        TagSearchQuery query = renderThroughNormalization(List.of(
                ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                        List.of(eq("tag_ego_weather", "晴天"), eq("tag_road_marking", "单虚线")), List.of()),
                group(eq("tag_participant_type_vehicle", "小型车"))));

        String clause = query.tagWhereClause();
        String weather = "ARRAY_CONTAINS(CAST(tags['tag_ego_weather'] AS ARRAY<STRING>), #{query.tagValues[0]})";
        String marking = "ARRAY_CONTAINS(CAST(tags['tag_road_marking'] AS ARRAY<STRING>), #{query.tagValues[1]})";
        String vehicle = "ARRAY_CONTAINS(CAST(tags['tag_participant_type_vehicle'] AS ARRAY<STRING>), #{query.tagValues[2]})";
        // EGO 组 WHERE OR + HAVING AND
        assertTrue(clause.contains("(" + weather + " OR " + marking + ")"), clause);
        assertTrue(clause.contains("SUM(CASE WHEN " + weather + " THEN 1 ELSE 0 END) > 0"
                + " AND SUM(CASE WHEN " + marking + " THEN 1 ELSE 0 END) > 0"), clause);
        // TARGET 组也参与 GROUP BY HAVING
        assertTrue(clause.contains("SUM(CASE WHEN (" + vehicle + ") THEN 1 ELSE 0 END) > 0"), clause);
        assertEquals(List.of("晴天", "单虚线", "小型车"), query.tagValues());
    }

    @Test
    void shouldKeepSingleEgoConditionAsRowLevel() {
        TagSearchQuery query = renderEgo(eq("tag_ego_weather", "晴天"));

        String clause = query.tagWhereClause();
        // 单条件不走 clip 级求交，保持行级 AND
        assertFalse(clause.contains("GROUP BY"), clause);
        assertFalse(clause.contains("target_id"), clause);
    }

    @Test
    void shouldRenderMultiEgoWithNumericComparisonAsClipLevel() {
        ConditionGroupReqVO egoGroup = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(eq("tag_ego_weather", "晴天"),
                        leaf("tag_ego_speed", ConditionOperatorEnum.GT, ConditionValueTypeEnum.NUMBER, 1.0)),
                List.of());

        TagSearchQuery query = builder.convertForUnified(
                List.of(new RowDomainGroup(TargetIdPredicate.IS_NULL, egoGroup)),
                null, DirectionEnum.NEXT, false, 20, 0, DT_RANGE, null);

        String clause = query.tagWhereClause();
        String weather = "ARRAY_CONTAINS(CAST(tags['tag_ego_weather'] AS ARRAY<STRING>), #{query.tagValues[0]})";
        String speed = "ARRAY_SIZE(ARRAY_FILTER(x -> x > #{query.tagValues[1]}, CAST(tags['tag_ego_speed'] AS ARRAY<DOUBLE>))) > 0";
        // WHERE OR 预过滤
        assertTrue(clause.contains("(" + weather + " OR " + speed + ")"), clause);
        // HAVING AND 断言
        assertTrue(clause.contains("GROUP BY clip_id HAVING ("
                + "SUM(CASE WHEN " + weather + " THEN 1 ELSE 0 END) > 0"
                + " AND SUM(CASE WHEN " + speed + " THEN 1 ELSE 0 END) > 0)"), clause);
        assertEquals(List.of("晴天", 1.0), query.tagValues());
    }

    // ==================== IN_ALL：值间 AND（clip 级逐值断言） ====================

    @Test
    void shouldRenderSingleInAllLeafAsClipLevelPerValueAssertions() {
        // 单叶子 IN_ALL 两值：WHERE 值间 OR 预过滤 + HAVING 逐值 SUM>0 AND（两值同帧一行与异帧
        // 两行的分布均由 clip 级逐值存在性覆盖，只含部分值的 clip 因另一值 SUM=0 被排除）
        TagSearchQuery query = renderEgo(inAll("tag_ego_weather", List.of("晴天", "雨天")));

        String w0 = "ARRAY_CONTAINS(CAST(tags['tag_ego_weather'] AS ARRAY<STRING>), #{query.tagValues[0]})";
        String w1 = "ARRAY_CONTAINS(CAST(tags['tag_ego_weather'] AS ARRAY<STRING>), #{query.tagValues[1]})";
        assertEquals("SELECT clip_id FROM dws.v_tag_result_retrieval"
                + " WHERE clip_start_date BETWEEN #{query.dtStart} AND #{query.dtEnd}"
                + " AND ((" + w0 + " OR " + w1 + "))"
                + " GROUP BY clip_id HAVING ((SUM(CASE WHEN " + w0 + " THEN 1 ELSE 0 END) > 0"
                + " AND SUM(CASE WHEN " + w1 + " THEN 1 ELSE 0 END) > 0))", query.tagWhereClause());
        assertEquals(List.of("晴天", "雨天"), query.tagValues());
    }

    @Test
    void shouldRenderInAllWithNormalLeafInAndGroup() {
        // IN_ALL 叶子 + 普通叶子同 AND 组：逐值断言与普通断言一起 AND
        ConditionGroupReqVO egoGroup = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(inAll("tag_ego_weather", List.of("晴天", "雨天")),
                        eq("tag_road_marking", "单虚线")), List.of());

        TagSearchQuery query = builder.convertForUnified(
                List.of(new RowDomainGroup(TargetIdPredicate.IS_NULL, egoGroup)),
                null, DirectionEnum.NEXT, false, 20, 0, DT_RANGE, null);

        String clause = query.tagWhereClause();
        String w0 = "ARRAY_CONTAINS(CAST(tags['tag_ego_weather'] AS ARRAY<STRING>), #{query.tagValues[0]})";
        String w1 = "ARRAY_CONTAINS(CAST(tags['tag_ego_weather'] AS ARRAY<STRING>), #{query.tagValues[1]})";
        String marking = "ARRAY_CONTAINS(CAST(tags['tag_road_marking'] AS ARRAY<STRING>), #{query.tagValues[2]})";
        assertTrue(clause.contains("(" + w0 + " OR " + w1 + " OR " + marking + ")"), clause);
        assertTrue(clause.contains("GROUP BY clip_id HAVING (("
                + "SUM(CASE WHEN " + w0 + " THEN 1 ELSE 0 END) > 0"
                + " AND SUM(CASE WHEN " + w1 + " THEN 1 ELSE 0 END) > 0)"
                + " AND SUM(CASE WHEN " + marking + " THEN 1 ELSE 0 END) > 0)"), clause);
        assertEquals(List.of("晴天", "雨天", "单虚线"), query.tagValues());
    }

    @Test
    void shouldRenderInAllInOrGroupAsWrappedOrMember() {
        // IN_ALL 叶子位于 OR 组：逐值断言树整体括号包裹后作为一个 OR 成员（IN_ALL 内部仍是 AND）
        ConditionGroupReqVO orGroup = ConditionGroupReqVO.of(ConditionLogicEnum.OR,
                List.of(inAll("tag_ego_weather", List.of("晴天", "雨天")),
                        eq("tag_road_marking", "单虚线")), List.of());

        TagSearchQuery query = builder.convertForUnified(
                List.of(new RowDomainGroup(TargetIdPredicate.IS_NULL, orGroup)),
                null, DirectionEnum.NEXT, false, 20, 0, DT_RANGE, null);

        String clause = query.tagWhereClause();
        String w0 = "ARRAY_CONTAINS(CAST(tags['tag_ego_weather'] AS ARRAY<STRING>), #{query.tagValues[0]})";
        String w1 = "ARRAY_CONTAINS(CAST(tags['tag_ego_weather'] AS ARRAY<STRING>), #{query.tagValues[1]})";
        String marking = "ARRAY_CONTAINS(CAST(tags['tag_road_marking'] AS ARRAY<STRING>), #{query.tagValues[2]})";
        assertTrue(clause.contains("(" + w0 + " OR " + w1 + " OR " + marking + ")"), clause);
        assertTrue(clause.contains("GROUP BY clip_id HAVING (("
                + "SUM(CASE WHEN " + w0 + " THEN 1 ELSE 0 END) > 0"
                + " AND SUM(CASE WHEN " + w1 + " THEN 1 ELSE 0 END) > 0)"
                + " OR SUM(CASE WHEN " + marking + " THEN 1 ELSE 0 END) > 0)"), clause);
        assertEquals(List.of("晴天", "雨天", "单虚线"), query.tagValues());
    }

    @Test
    void shouldBindInAllValuesOnceBetweenWhereAndHaving() {
        // 值只绑定一次：同一值的占位符索引在 WHERE 预过滤与 HAVING 断言中一致
        TagSearchQuery query = renderEgo(inAll("tag_ego_weather", List.of("晴天", "雨天")));

        String clause = query.tagWhereClause();
        for (int i = 0; i < 2; i++) {
            String placeholder = "#{query.tagValues[" + i + "]}";
            assertEquals(2, countOccurrences(clause, placeholder),
                    "占位符 " + placeholder + " 应在 WHERE 与 HAVING 各出现一次");
        }
        assertEquals(List.of("晴天", "雨天"), query.tagValues());
    }

    @Test
    void shouldRenderSingleValueInAllAsRowLevelContainsEquivalent() {
        // 单值 List 合法：语义退化为「该值存在」（等价 CONTAINS 单值），保持行级渲染不强制 clip 级
        TagSearchQuery query = renderEgo(inAll("tag_ego_weather", List.of("晴天")));

        assertEquals(HEAD + " AND ((ARRAY_CONTAINS(CAST(tags['tag_ego_weather']"
                + " AS ARRAY<STRING>), #{query.tagValues[0]})))", query.tagWhereClause());
        assertFalse(query.tagWhereClause().contains("GROUP BY"), query.tagWhereClause());
        assertEquals(List.of("晴天"), query.tagValues());
    }

    @Test
    void shouldFailClosedOnInvalidInAllValue() {
        // 空 List / null / 非 List 标量 → fail-closed 抛 ConditionValueInvalidException，错误信息含 field 名
        for (Object invalid : java.util.Arrays.asList(List.of(), null, "晴天")) {
            ConditionValueInvalidException ex = assertThrows(ConditionValueInvalidException.class,
                    () -> renderEgo(leaf("tag_ego_weather", ConditionOperatorEnum.IN_ALL,
                            ConditionValueTypeEnum.STRING, invalid)));
            assertTrue(ex.getMessage().startsWith("tag_ego_weather 的 IN_ALL 条件值必须为非空 List"),
                    ex.getMessage());
        }
    }

    private static ConditionReqVO inAll(String field, List<Object> value) {
        return leaf(field, ConditionOperatorEnum.IN_ALL, ConditionValueTypeEnum.STRING, value);
    }

    // ==================== NOT_IN_ALL：全称否定（必须有该标签 + clip 级零命中） ====================

    @Test
    void shouldRenderNotInAllAsPresentAndZeroHitAssertions() {
        // 必须有该标签：存在性断言 + 零命中断言；预过滤为标签存在行（无标签行不可能是违规行）
        TagSearchQuery query = renderEgo(notInAll("tag_ego_weather", List.of("晴天", "雨天")));

        String present = "tags['tag_ego_weather'] IS NOT NULL";
        String w0 = "ARRAY_CONTAINS(CAST(tags['tag_ego_weather'] AS ARRAY<STRING>), #{query.tagValues[0]})";
        String w1 = "ARRAY_CONTAINS(CAST(tags['tag_ego_weather'] AS ARRAY<STRING>), #{query.tagValues[1]})";
        assertEquals("SELECT clip_id FROM dws.v_tag_result_retrieval"
                + " WHERE clip_start_date BETWEEN #{query.dtStart} AND #{query.dtEnd}"
                + " AND ((" + present + "))"
                + " GROUP BY clip_id HAVING ((SUM(CASE WHEN " + present + " THEN 1 ELSE 0 END) > 0"
                + " AND SUM(CASE WHEN (" + w0 + " OR " + w1
                + ") THEN 1 ELSE 0 END) = 0))", query.tagWhereClause());
        assertEquals(List.of("晴天", "雨天"), query.tagValues());
    }

    @Test
    void shouldPrefilterPositiveAndPresentRowsWhenNotInAllCoexists() {
        // NOT_IN_ALL 与普通叶子同 AND 组：普通叶子为存在性断言，全称否定为存在性 + 零命中断言；
        // 预过滤 = 正向断言行 ∪ 标签存在行（无标签行不可能是违规行，可安全剪枝）
        ConditionGroupReqVO egoGroup = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(eq("tag_road_marking", "单虚线"),
                        notInAll("tag_ego_weather", List.of("晴天", "雨天"))), List.of());
        TagSearchQuery query = builder.convertForUnified(
                List.of(new RowDomainGroup(TargetIdPredicate.IS_NULL, egoGroup)),
                null, DirectionEnum.NEXT, false, 20, 0, DT_RANGE, null);

        String marking = "ARRAY_CONTAINS(CAST(tags['tag_road_marking'] AS ARRAY<STRING>), #{query.tagValues[0]})";
        String present = "tags['tag_ego_weather'] IS NOT NULL";
        String h0 = "ARRAY_CONTAINS(CAST(tags['tag_ego_weather'] AS ARRAY<STRING>), #{query.tagValues[1]})";
        String h1 = "ARRAY_CONTAINS(CAST(tags['tag_ego_weather'] AS ARRAY<STRING>), #{query.tagValues[2]})";
        assertEquals("SELECT clip_id FROM dws.v_tag_result_retrieval"
                + " WHERE clip_start_date BETWEEN #{query.dtStart} AND #{query.dtEnd}"
                + " AND ((" + marking + " OR " + present + "))"
                + " GROUP BY clip_id HAVING (SUM(CASE WHEN " + marking + " THEN 1 ELSE 0 END) > 0"
                + " AND (SUM(CASE WHEN " + present + " THEN 1 ELSE 0 END) > 0"
                + " AND SUM(CASE WHEN (" + h0 + " OR " + h1 + ") THEN 1 ELSE 0 END) = 0))",
                query.tagWhereClause());
        assertEquals(List.of("单虚线", "晴天", "雨天"), query.tagValues());
    }

    @Test
    void shouldPairNotInAllAssertionsInsideOrGroup() {
        // OR 组内 NOT_IN_ALL：存在性 + 零命中断言必须成对 AND 包裹为单个 OR 成员，
        // 拆散后存在性守卫会被 OR 短路——标签缺失的 clip 与命中列表的 clip 都会误召回
        ConditionGroupReqVO orGroup = ConditionGroupReqVO.of(ConditionLogicEnum.OR,
                List.of(eq("tag_road_marking", "单虚线"),
                        notInAll("tag_ego_weather", List.of("晴天", "雨天"))), List.of());
        TagSearchQuery query = builder.convertForUnified(
                List.of(new RowDomainGroup(TargetIdPredicate.IS_NULL, orGroup)),
                null, DirectionEnum.NEXT, false, 20, 0, DT_RANGE, null);

        String marking = "ARRAY_CONTAINS(CAST(tags['tag_road_marking'] AS ARRAY<STRING>), #{query.tagValues[0]})";
        String present = "tags['tag_ego_weather'] IS NOT NULL";
        String h0 = "ARRAY_CONTAINS(CAST(tags['tag_ego_weather'] AS ARRAY<STRING>), #{query.tagValues[1]})";
        String h1 = "ARRAY_CONTAINS(CAST(tags['tag_ego_weather'] AS ARRAY<STRING>), #{query.tagValues[2]})";
        assertEquals("SELECT clip_id FROM dws.v_tag_result_retrieval"
                        + " WHERE clip_start_date BETWEEN #{query.dtStart} AND #{query.dtEnd}"
                        + " AND ((" + marking + " OR " + present + "))"
                        + " GROUP BY clip_id HAVING (SUM(CASE WHEN " + marking + " THEN 1 ELSE 0 END) > 0"
                        + " OR (SUM(CASE WHEN " + present + " THEN 1 ELSE 0 END) > 0"
                        + " AND SUM(CASE WHEN (" + h0 + " OR " + h1 + ") THEN 1 ELSE 0 END) = 0))",
                query.tagWhereClause());
        assertEquals(List.of("单虚线", "晴天", "雨天"), query.tagValues());
    }

    @Test
    void shouldFailClosedOnInvalidNotInAllValue() {
        // 空 List / null / 非 List 标量 → fail-closed 抛 ConditionValueInvalidException，错误信息含 field 名
        for (Object invalid : java.util.Arrays.asList(List.of(), null, "晴天")) {
            ConditionValueInvalidException ex = assertThrows(ConditionValueInvalidException.class,
                    () -> renderEgo(leaf("tag_ego_weather", ConditionOperatorEnum.NOT_IN_ALL,
                            ConditionValueTypeEnum.STRING, invalid)));
            assertTrue(ex.getMessage().startsWith("tag_ego_weather 的 NOT_IN_ALL 条件值必须为非空 List"),
                    ex.getMessage());
        }
    }

    private static ConditionReqVO notInAll(String field, List<Object> value) {
        return leaf(field, ConditionOperatorEnum.NOT_IN_ALL, ConditionValueTypeEnum.STRING, value);
    }

    private static int countOccurrences(String text, String token) {
        int count = 0;
        int index = 0;
        while ((index = text.indexOf(token, index)) >= 0) {
            count++;
            index += token.length();
        }
        return count;
    }

    // ==================== 辅助 ====================

    private void assertLeaf(ConditionReqVO cond, String expectedLeaf, List<Object> expectedValues) {
        TagSearchQuery query = renderEgo(cond);
        assertEquals(HEAD + " AND ((" + expectedLeaf + "))", query.tagWhereClause());
        assertEquals(expectedValues, query.tagValues());
    }

    // ==================== 打标来源（result_source）过滤 ====================

    @Test
    void shouldRenderResultSourceOnlySelect() {
        TagSearchQuery query = builder.convertForUnified(null, List.of(), null, DirectionEnum.NEXT, false,
                20, 0, DT_RANGE, null, null, null, List.of("AI", "MANUAL"));

        assertEquals(HEAD + " AND result_source IN (#{query.resultSources[0]}, #{query.resultSources[1]})",
                query.tagWhereClause());
        assertNull(query.tagValues());
        assertEquals(List.of("AI", "MANUAL"), query.resultSources());
    }

    @Test
    void shouldRenderResultSourceFilterWithRowConditionsWithoutChangingTagValueIndexes() {
        TagSearchQuery query = builder.convertForUnified(null,
                List.of(new RowDomainGroup(TargetIdPredicate.IS_NULL, group(eq("tag_road_marking", "单虚线")))),
                null, DirectionEnum.NEXT, false, 20, 0, DT_RANGE, null, null, null, List.of("AI"));

        assertEquals(HEAD + " AND result_source IN (#{query.resultSources[0]})"
                        + " AND ((ARRAY_CONTAINS(CAST(tags['tag_road_marking'] AS ARRAY<STRING>),"
                        + " #{query.tagValues[0]})))",
                query.tagWhereClause());
        assertEquals(List.of("单虚线"), query.tagValues());
        assertEquals(List.of("AI"), query.resultSources());
    }

    @Test
    void shouldQuerySourceOnlyWhenTagFilterMissing() throws Exception {
        TagSearchMapper mapper = mock(TagSearchMapper.class);
        TagClipRow row = new TagClipRow();
        row.setClipId("clip-1");
        when(mapper.tagSearchClipCombine(any())).thenReturn(List.of(row));
        when(mapper.tagSearchCountCombine(any())).thenReturn(2L);
        TagSearchRepository repository = new TagSearchRepository();
        setField(repository, "tagSearchMapper", mapper);
        setField(builder, "tagSearchRepository", repository);
        TaggingSourceAdapter adapter = new TaggingSourceAdapter();
        setField(adapter, "tagTableQueryStrategyResolver",
                new TagTableQueryStrategyResolver(List.of(builder), TagTableModeEnum.COMBINE));
        setField(adapter, "tagFormRouter", tagFormRouter);
        setField(adapter, "tagFilterFolder", new TagFilterFolder());
        setField(adapter, "dtRangeResolver", new DtRangeResolver());
        setField(adapter, "queryEngineProperties", new QueryEngineProperties());
        QueryContext context = new QueryContext("test", new TimeRangeReqVO("2026-01-01", "2026-01-31", null),
                null, null, null, List.of("AI"), new PageReqVO(1, 20), null, null, DirectionEnum.NEXT);

        SourceQueryResult result = adapter.queryUnified(context);

        assertEquals(List.of("clip-1"), result.clipIds());
        assertEquals(2L, result.totalCount());
        ArgumentCaptor<TagSearchQuery> page = ArgumentCaptor.forClass(TagSearchQuery.class);
        ArgumentCaptor<TagSearchQuery> count = ArgumentCaptor.forClass(TagSearchQuery.class);
        verify(mapper).tagSearchClipCombine(page.capture());
        verify(mapper).tagSearchCountCombine(count.capture());
        verifyNoMoreInteractions(mapper);
        for (TagSearchQuery query : List.of(page.getValue(), count.getValue())) {
            assertEquals(HEAD + " AND result_source IN (#{query.resultSources[0]})", query.tagWhereClause());
            assertEquals(List.of("AI"), query.resultSources());
            assertNull(query.tagValues());
        }
    }

    private TagSearchQuery renderEgo(ConditionReqVO cond) {
        return builder.convertForUnified(List.of(new RowDomainGroup(TargetIdPredicate.IS_NULL, group(cond))),
                null, DirectionEnum.NEXT, false, 20, 0, DT_RANGE, null);
    }

    private TagSearchQuery renderThroughNormalization(List<ConditionGroupReqVO> groups) {
        TagFilterFolder folder = new TagFilterFolder();
        List<ConditionGroupReqVO> folded = folder.fold(tagFormRouter.normalizeFrameGrouping(groups));
        assertNull(tagFormRouter.validateCrossDomainOr(folded));
        return builder.convertForUnified(folded, tagFormRouter.splitByRowDomain(folded),
                null, DirectionEnum.NEXT, false, 20, 0, DT_RANGE, null);
    }

    private static BoundSql mapperSql(String statement, TagSearchQuery query) throws Exception {
        Configuration configuration = new Configuration();
        Properties variables = new Properties();
        variables.setProperty("dbs.dws", "dws");
        configuration.setVariables(variables);
        String resource = "mapper/selectdb/TagSearchMapper.xml";
        try (InputStream input = CombineTagQueryBuilderTest.class.getClassLoader().getResourceAsStream(resource)) {
            assertNotNull(input);
            new XMLMapperBuilder(input, configuration, resource, configuration.getSqlFragments()).parse();
        }
        return configuration.getMappedStatement("com.deepway.adc.datamini.dal.mapper.selectdb.TagSearchMapper."
                + statement).getBoundSql(Map.of("query", query));
    }

    private static ConditionReqVO eq(String field, Object value) {
        return leaf(field, ConditionOperatorEnum.EQ, ConditionValueTypeEnum.STRING, value);
    }

    private static ConditionReqVO leaf(String field, ConditionOperatorEnum operator,
                                       ConditionValueTypeEnum valueType, Object value) {
        ConditionReqVO cond = new ConditionReqVO();
        cond.setField(field);
        cond.setOperator(operator);
        cond.setValueType(valueType);
        cond.setValue(value);
        return cond;
    }

    private static ConditionGroupReqVO group(ConditionReqVO cond) {
        return ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(cond), List.of());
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

    private static final class StubTagScopeRegistry extends TagScopeRegistry {

        private final Map<String, EnumSet<TagScope>> scopeMap;

        private StubTagScopeRegistry(Map<String, EnumSet<TagScope>> scopeMap) {
            this.scopeMap = scopeMap;
        }

        @Override
        public EnumSet<TagScope> scopeOf(String tagCode) {
            EnumSet<TagScope> scopes = scopeMap.get(tagCode);
            return scopes != null ? EnumSet.copyOf(scopes) : EnumSet.noneOf(TagScope.class);
        }
    }
}

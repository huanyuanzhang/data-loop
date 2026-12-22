package com.deepway.adc.datamini.service.support;

import com.deepway.adc.datamini.controller.vo.clip.ConditionGroupReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ConditionReqVO;
import com.deepway.adc.datamini.controller.vo.clip.TagFrameRangeReqVO;
import com.deepway.adc.datamini.controller.vo.clip.TagFrameRangeRespVO;
import com.deepway.adc.datamini.controller.vo.clip.TimeRangeReqVO;
import com.deepway.adc.datamini.dal.dataobject.tag.TagDefinitionDO;
import com.deepway.adc.datamini.enums.ConditionLogicEnum;
import com.deepway.adc.datamini.enums.ConditionOperatorEnum;
import com.deepway.adc.datamini.enums.ConditionValueTypeEnum;
import com.deepway.adc.datamini.enums.TagTableModeEnum;
import com.deepway.adc.framework.common.exception.ServiceException;
import com.deepway.adc.datamini.repository.query.tag.TagFrameRangeQuery;
import com.deepway.adc.datamini.repository.tag.TagDefinitionRepository;
import com.deepway.adc.datamini.service.adapter.tagging.DtRangeResolver;
import com.deepway.adc.datamini.service.adapter.tagging.DtRangeResolver.DtRange;
import com.deepway.adc.datamini.service.adapter.tagging.TagFrameRangeUnit;
import com.deepway.adc.datamini.service.adapter.tagging.TagFrameRangeUnitExtractor;
import com.deepway.adc.datamini.service.adapter.tagging.TagTableQueryStrategy;
import com.deepway.adc.datamini.service.adapter.tagging.TagTableQueryStrategyResolver;
import com.deepway.adc.datamini.service.dto.query.GuardedResult;
import com.deepway.adc.datamini.service.dto.query.TagScope;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * 帧范围单查编排（/clips/tagHitFrameRange）：只查请求的这一个 clipNo、
 * EGO 跨行合并 / TARGET 按 target_id 分行、失败抛 30008 不降级查库、各跳过场景不查库。
 */
class TagFrameRangeServiceTest {

    private TagFrameRangeUnitExtractor unitExtractor;
    private TagTableQueryStrategyResolver strategyResolver;
    private TagTableQueryStrategy strategy;
    private DtRangeResolver dtRangeResolver;
    private QueryExecutor queryExecutor;
    private TagDefinitionRepository tagDefinitionRepository;
    private TagFrameRangeService service;

    private static final DtRange DT_RANGE = new DtRange("20260101", "20260131");

    @BeforeEach
    void setUp() {
        unitExtractor = mock(TagFrameRangeUnitExtractor.class);
        strategyResolver = mock(TagTableQueryStrategyResolver.class);
        dtRangeResolver = mock(DtRangeResolver.class);
        queryExecutor = mock(QueryExecutor.class);
        tagDefinitionRepository = mock(TagDefinitionRepository.class);
        service = new TagFrameRangeService();
        inject("unitExtractor", unitExtractor);
        inject("strategyResolver", strategyResolver);
        inject("dtRangeResolver", dtRangeResolver);
        inject("queryExecutor", queryExecutor);
        inject("tagDefinitionRepository", tagDefinitionRepository);
    }

    @Test
    void shouldQueryOnlyRequestedClipNoAndAssembleRanges() {
        TagFrameRangeUnit ego = new TagFrameRangeUnit(1, TagScope.EGO,
                ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(strEq("tag_ego_weather", "晴天")), List.of()),
                List.of(strEq("tag_ego_weather", "晴天")));
        TagFrameRangeUnit target = new TagFrameRangeUnit(2, TagScope.TARGET,
                ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(strEq("tag_participant_type_vehicle", "小型车")), List.of()),
                List.of(strEq("tag_participant_type_vehicle", "小型车")));
        stubCommon(List.of(ego, target));

        TagFrameRangeQuery query = new TagFrameRangeQuery("cols", "filter",
                List.of("晴天", "小型车"), List.of("clip-A"), "2026-01-01", "2026-01-31");
        when(strategy.buildFrameRangeQuery(anyList(), anyList(), eq(DT_RANGE))).thenReturn(query);
        when(queryExecutor.executeGuarded(eq("tagging"), any())).thenReturn(GuardedResult.ok(List.of(
                row("clip-A", "T1", "AI", 100L, 200L, 300L, 500L),
                row("clip-A", "T2", "AI", 50L, 400L, null, null),
                row("clip-B", null, "AI", 10L, 20L, null, null))));
        when(tagDefinitionRepository.selectByTagDefinitionCodes(anyList())).thenReturn(List.of(
                tagDef("tag_ego_weather", "天气"), tagDef("tag_participant_type_vehicle", "车辆类型")));

        List<TagFrameRangeRespVO> ranges = service.query(request("clip-A"));

        // clipNos 只含请求的单个 clipNo
        ArgumentCaptor<List<String>> clipNosCaptor = ArgumentCaptor.forClass(List.class);
        verify(strategy).buildFrameRangeQuery(anyList(), clipNosCaptor.capture(), eq(DT_RANGE));
        assertEquals(List.of("clip-A"), clipNosCaptor.getValue());
        verify(queryExecutor).executeGuarded(eq("tagging"), any());

        // EGO 跨 (clip,target) 行合并为一条；TARGET 按 target_id 分行；范围外 clip-B 的行不混入
        assertEquals(2, ranges.size());
        TagFrameRangeRespVO egoA = ranges.get(0);
        assertEquals(1, egoA.getUnitNo());
        assertEquals("EGO", egoA.getScope());
        assertEquals("AI", egoA.getResultSource());
        assertEquals("50", egoA.getFirstFrameTs());
        assertEquals("400", egoA.getLastFrameTs());
        assertEquals(1, egoA.getTags().size());
        assertEquals("tag_ego_weather", egoA.getTags().get(0).getTagCode());
        assertEquals("天气", egoA.getTags().get(0).getTagName());
        assertEquals("晴天", egoA.getTags().get(0).getValue());
        TagFrameRangeRespVO targetA = ranges.get(1);
        assertEquals(2, targetA.getUnitNo());
        assertEquals("TARGET", targetA.getScope());
        assertEquals("AI", targetA.getResultSource());
        assertEquals("T1", targetA.getTargetId());
        assertEquals("300", targetA.getFirstFrameTs());
        assertEquals("500", targetA.getLastFrameTs());
    }

    /**
     * result_source 分组：同一 (单元, target) 不同来源各返回一行，范围按来源独立合并、
     * 互不串扰；排序在同一 unitNo 内按 resultSource 稳定排列。
     */
    @Test
    void shouldSplitRangesByResultSource() {
        TagFrameRangeUnit ego = new TagFrameRangeUnit(1, TagScope.EGO,
                ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(strEq("tag_ego_weather", "晴天")), List.of()),
                List.of(strEq("tag_ego_weather", "晴天")));
        TagFrameRangeUnit target = new TagFrameRangeUnit(2, TagScope.TARGET,
                ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(strEq("tag_participant_type_vehicle", "小型车")), List.of()),
                List.of(strEq("tag_participant_type_vehicle", "小型车")));
        stubCommon(List.of(ego, target));
        when(strategy.buildFrameRangeQuery(anyList(), anyList(), eq(DT_RANGE)))
                .thenReturn(new TagFrameRangeQuery("cols", "filter", List.of("晴天", "小型车"),
                        List.of("clip-A"), "2026-01-01", "2026-01-31"));
        when(queryExecutor.executeGuarded(eq("tagging"), any())).thenReturn(GuardedResult.ok(List.of(
                row("clip-A", "T1", "AI", 100L, 200L, 300L, 500L),
                row("clip-A", "T1", "MANUAL", 10L, 20L, 50L, 80L))));
        when(tagDefinitionRepository.selectByTagDefinitionCodes(anyList())).thenReturn(List.of());

        List<TagFrameRangeRespVO> ranges = service.query(request("clip-A"));

        assertEquals(4, ranges.size());
        // unitNo=1 的两个来源行
        assertEquals("AI", ranges.get(0).getResultSource());
        assertEquals("100", ranges.get(0).getFirstFrameTs());
        assertEquals("200", ranges.get(0).getLastFrameTs());
        assertEquals("MANUAL", ranges.get(1).getResultSource());
        assertEquals("10", ranges.get(1).getFirstFrameTs());
        assertEquals("20", ranges.get(1).getLastFrameTs());
        // unitNo=2（TARGET, T1）的两个来源行
        assertEquals(2, ranges.get(2).getUnitNo());
        assertEquals("AI", ranges.get(2).getResultSource());
        assertEquals("T1", ranges.get(2).getTargetId());
        assertEquals("300", ranges.get(2).getFirstFrameTs());
        assertEquals("500", ranges.get(2).getLastFrameTs());
        assertEquals(2, ranges.get(3).getUnitNo());
        assertEquals("MANUAL", ranges.get(3).getResultSource());
        assertEquals("T1", ranges.get(3).getTargetId());
        assertEquals("50", ranges.get(3).getFirstFrameTs());
        assertEquals("80", ranges.get(3).getLastFrameTs());
    }

    /**
     * TARGET 单元优先输出非空 target_id 分行；仅命中在无 target_id 行上时（目标物标签
     * 冗余在自车行等场景）回退输出一条 targetId=null 的跨行聚合，不丢弃证据。
     * 兜底判定按 (单元, result_source) 粒度：同一来源已有非空 target 命中时忽略该来源的 NULL 组，
     * 另一来源无非空 target 命中时仍回退输出。
     */
    @Test
    void shouldPreferNonNullTargetRowsAndFallbackToNullRows() {
        TagFrameRangeUnit target = new TagFrameRangeUnit(1, TagScope.TARGET,
                ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(strEq("tag_participant_type_vehicle", "小型车")), List.of()),
                List.of(strEq("tag_participant_type_vehicle", "小型车")));
        stubCommon(List.of(target));
        TagFrameRangeQuery query = new TagFrameRangeQuery("cols", "filter",
                List.of("小型车"), List.of("clip-A"), "2026-01-01", "2026-01-31");
        when(strategy.buildFrameRangeQuery(anyList(), anyList(), eq(DT_RANGE))).thenReturn(query);
        when(queryExecutor.executeGuarded(eq("tagging"), any())).thenReturn(GuardedResult.ok(List.of(
                row("clip-A", "T1", "AI", 100L, 200L, null, null),
                row("clip-A", null, "AI", 50L, 400L, null, null),
                row("clip-A", null, "MANUAL", 10L, 20L, null, null),
                row("clip-B", null, "AI", 10L, 20L, null, null))));
        when(tagDefinitionRepository.selectByTagDefinitionCodes(anyList())).thenReturn(List.of());

        // clip-A：AI 来源已有非空 target 命中，其 NULL 组兜底被忽略；MANUAL 来源无非空 target，回退 NULL 组
        List<TagFrameRangeRespVO> rangesA = service.query(request("clip-A"));
        assertEquals(2, rangesA.size());
        assertEquals("AI", rangesA.get(0).getResultSource());
        assertEquals("T1", rangesA.get(0).getTargetId());
        assertEquals("100", rangesA.get(0).getFirstFrameTs());
        assertEquals("200", rangesA.get(0).getLastFrameTs());
        assertEquals("MANUAL", rangesA.get(1).getResultSource());
        assertNull(rangesA.get(1).getTargetId());
        assertEquals("10", rangesA.get(1).getFirstFrameTs());
        assertEquals("20", rangesA.get(1).getLastFrameTs());

        // clip-B：无非空 target 命中，回退 NULL 组聚合（targetId=null）
        List<TagFrameRangeRespVO> rangesB = service.query(request("clip-B"));
        assertEquals(1, rangesB.size());
        assertEquals("AI", rangesB.get(0).getResultSource());
        assertNull(rangesB.get(0).getTargetId());
        assertEquals("10", rangesB.get(0).getFirstFrameTs());
        assertEquals("20", rangesB.get(0).getLastFrameTs());
    }

    @Test
    void shouldSkipQueryWhenNoTagFilterNoUnitsDtMissingOrNullQuery() {
        // 无标签条件
        assertEquals(List.of(), service.query(new TagFrameRangeReqVO("clip-A", collectTime(), null)));
        verifyNoInteractions(queryExecutor);

        // 无可计算单元
        stubCommon(List.of());
        assertEquals(List.of(), service.query(request("clip-A")));
        verify(strategy, never()).buildFrameRangeQuery(anyList(), anyList(), any());

        // dt 缺失（防御性跳过）
        stubCommon(List.of(egoUnit()));
        when(dtRangeResolver.resolve(any())).thenReturn(null);
        assertEquals(List.of(), service.query(request("clip-A")));
        verify(strategy, never()).buildFrameRangeQuery(anyList(), anyList(), any());

        // 策略无可执行查询
        stubCommon(List.of(egoUnit()));
        when(strategy.buildFrameRangeQuery(anyList(), anyList(), eq(DT_RANGE))).thenReturn(null);
        assertEquals(List.of(), service.query(request("clip-A")));
        verifyNoInteractions(queryExecutor);
    }

    /**
     * 非 COMBINE 表模式（FRAME）：策略未覆盖帧范围执行，基类默认返回空 →
     * 返回空列表、不报错、不查标签名称。
     */
    @Test
    void shouldReturnEmptyOnStrategyWithoutFrameRangeSupport() {
        TagTableQueryStrategy frameStrategy = mock(TagTableQueryStrategy.class);
        when(frameStrategy.mode()).thenReturn(TagTableModeEnum.FRAME);
        when(strategyResolver.current()).thenReturn(frameStrategy);
        when(unitExtractor.extract(anyList())).thenReturn(List.of(egoUnit()));
        when(dtRangeResolver.resolve(any())).thenReturn(DT_RANGE);
        when(frameStrategy.buildFrameRangeQuery(anyList(), anyList(), eq(DT_RANGE)))
                .thenReturn(new TagFrameRangeQuery("cols", "filter", List.of("晴天"),
                        List.of("clip-A"), "2026-01-01", "2026-01-31"));
        when(frameStrategy.queryFrameRanges(any())).thenReturn(List.of());
        // executeGuarded mock 真正执行 supplier，验证 FRAME 策略走基类默认实现返回空
        when(queryExecutor.executeGuarded(eq("tagging"), any())).thenAnswer(inv ->
                GuardedResult.ok(((java.util.function.Supplier<?>) inv.getArgument(1)).get()));

        List<TagFrameRangeRespVO> ranges = service.query(request("clip-A"));

        verify(frameStrategy).queryFrameRanges(any());
        verifyNoInteractions(tagDefinitionRepository);
        assertTrue(ranges.isEmpty());
    }

    @Test
    void shouldThrow30008WithoutDowngradeOnGuardedFailure() {
        stubCommon(List.of(egoUnit()));
        when(strategy.buildFrameRangeQuery(anyList(), anyList(), eq(DT_RANGE)))
                .thenReturn(new TagFrameRangeQuery("cols", "filter", List.of("晴天"),
                        List.of("clip-A"), "2026-01-01", "2026-01-31"));
        when(queryExecutor.executeGuarded(eq("tagging"), any())).thenReturn(GuardedResult.timeout("tagging"));

        // 熔断/超时失败：禁止任何数据库查询降级（含标签名称查询），抛 30008
        ServiceException ex = assertThrows(ServiceException.class, () -> service.query(request("clip-A")));
        assertEquals(30008, ex.getCode());
        assertTrue(ex.getMessage().contains("source_timeout:tagging"), "错误串明细应进 msg：{} 占位");
        verifyNoInteractions(tagDefinitionRepository);
    }

    @Test
    void shouldReturnEmptyWithoutTagNamesWhenNoEvidenceRows() {
        stubCommon(List.of(egoUnit()));
        when(strategy.buildFrameRangeQuery(anyList(), anyList(), eq(DT_RANGE)))
                .thenReturn(new TagFrameRangeQuery("cols", "filter", List.of("晴天"),
                        List.of("clip-A"), "2026-01-01", "2026-01-31"));
        when(queryExecutor.executeGuarded(eq("tagging"), any())).thenReturn(GuardedResult.ok(List.of()));

        assertEquals(List.of(), service.query(request("clip-A")));
        verifyNoInteractions(tagDefinitionRepository);
    }

    /**
     * 可用性标记（/clips/query 回填 tagFrameRangeAvailable）：无标签条件直接 false 且不碰策略；
     * 策略支持（COMBINE）且有可计算单元 → true；仅 COMBINE 但无可计算单元 → false。
     */
    @Test
    void shouldMarkAvailableOnlyWithSupportedStrategyAndComputableUnits() {
        // 无标签条件：不碰策略与单元提取
        assertFalse(service.available(null));
        assertFalse(service.available(List.of()));
        verifyNoInteractions(strategyResolver, unitExtractor);

        // COMBINE 且有可计算单元：true
        stubCommon(List.of(egoUnit()));
        assertTrue(service.available(List.of(
                ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(strEq("tag_ego_weather", "晴天")), List.of()))));

        // COMBINE 但无可计算单元：false
        stubCommon(List.of());
        assertFalse(service.available(List.of(
                ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(strEq("tag_ego_weather", "晴天")), List.of()))));
    }

    /** 策略不支持帧范围（FRAME）：false 且短路，不提取单元。 */
    @Test
    void shouldShortCircuitUnitExtractionOnUnsupportedStrategy() {
        TagTableQueryStrategy frameStrategy = mock(TagTableQueryStrategy.class);
        when(frameStrategy.mode()).thenReturn(TagTableModeEnum.FRAME);
        when(strategyResolver.current()).thenReturn(frameStrategy);

        assertFalse(service.available(List.of(
                ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(strEq("tag_ego_weather", "晴天")), List.of()))));
        verify(unitExtractor, never()).extract(anyList());
    }

    private TagFrameRangeUnit egoUnit() {
        return new TagFrameRangeUnit(1, TagScope.EGO,
                ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(strEq("tag_ego_weather", "晴天")), List.of()),
                List.of(strEq("tag_ego_weather", "晴天")));
    }

    private void stubCommon(List<TagFrameRangeUnit> units) {
        strategy = mock(TagTableQueryStrategy.class);
        when(strategy.mode()).thenReturn(TagTableModeEnum.COMBINE);
        when(strategy.supportsFrameRangeQuery()).thenReturn(true);
        when(strategyResolver.current()).thenReturn(strategy);
        when(unitExtractor.extract(anyList())).thenReturn(units);
        when(dtRangeResolver.resolve(any())).thenReturn(DT_RANGE);
    }

    private static LinkedHashMap<String, Object> row(String clipId, String targetId, String resultSource,
                                                     Long u1First, Long u1Last, Long u2First, Long u2Last) {
        LinkedHashMap<String, Object> row = new LinkedHashMap<>();
        row.put("clip_id", clipId);
        row.put("target_id", targetId);
        row.put("result_source", resultSource);
        row.put("u1_first", u1First);
        row.put("u1_last", u1Last);
        row.put("u2_first", u2First);
        row.put("u2_last", u2Last);
        return row;
    }

    private static TagDefinitionDO tagDef(String tagCode, String tagName) {
        TagDefinitionDO definition = new TagDefinitionDO();
        definition.setTagCode(tagCode);
        definition.setTagName(tagName);
        return definition;
    }

    private static TagFrameRangeReqVO request(String clipNo) {
        return new TagFrameRangeReqVO(clipNo, collectTime(), List.of(
                ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(
                        strEq("tag_ego_weather", "晴天"),
                        strEq("tag_participant_type_vehicle", "小型车")), List.of())));
    }

    private static TimeRangeReqVO collectTime() {
        return new TimeRangeReqVO("2026-01-01T00:00:00Z", "2026-01-31T23:59:59Z", null);
    }

    private static ConditionReqVO strEq(String field, Object value) {
        ConditionReqVO cond = new ConditionReqVO();
        cond.setField(field);
        cond.setOperator(ConditionOperatorEnum.EQ);
        cond.setValueType(ConditionValueTypeEnum.STRING);
        cond.setValue(value);
        return cond;
    }

    private void inject(String fieldName, Object value) {
        try {
            java.lang.reflect.Field field = TagFrameRangeService.class.getDeclaredField(fieldName);
            field.setAccessible(true);
            field.set(service, value);
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException(e);
        }
    }
}

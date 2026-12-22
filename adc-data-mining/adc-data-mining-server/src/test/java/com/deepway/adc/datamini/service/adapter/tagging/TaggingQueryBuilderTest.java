package com.deepway.adc.datamini.service.adapter.tagging;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.deepway.adc.datamini.config.QueryEngineProperties;
import com.deepway.adc.datamini.config.SelectDbSchemaProperties;
import com.deepway.adc.datamini.config.TagScopeProperties;
import com.deepway.adc.datamini.controller.vo.clip.ConditionGroupReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ConditionReqVO;
import com.deepway.adc.datamini.controller.vo.clip.DatasetRefReqVO;
import com.deepway.adc.datamini.controller.vo.clip.GtPreheatStatusConditionReqVO;
import com.deepway.adc.datamini.controller.vo.clip.PageReqVO;
import com.deepway.adc.datamini.controller.vo.clip.TimeRangeReqVO;
import com.deepway.adc.datamini.enums.ConditionLogicEnum;
import com.deepway.adc.datamini.enums.ConditionOperatorEnum;
import com.deepway.adc.datamini.enums.ConditionValueTypeEnum;
import com.deepway.adc.datamini.enums.DirectionEnum;
import com.deepway.adc.datamini.enums.TagTableModeEnum;
import com.deepway.adc.datamini.framework.exception.ConditionValueInvalidException;
import com.deepway.adc.datamini.dal.mapper.selectdb.TagSearchMapper;
import com.deepway.adc.datamini.repository.query.tag.TagFrameRangeQuery;
import com.deepway.adc.datamini.repository.query.tag.TagSearchQuery;
import com.deepway.adc.datamini.repository.selectdb.TagSearchRepository;
import com.deepway.adc.datamini.service.adapter.impl.TaggingSourceAdapter;
import com.deepway.adc.datamini.service.dto.query.QueryContext;
import com.deepway.adc.datamini.service.adapter.tagging.DtRangeResolver.DtRange;
import com.deepway.adc.datamini.service.adapter.tagging.TagFormRouter.RowDomainGroup;
import com.deepway.adc.datamini.service.adapter.tagging.TagFormRouter.TargetIdPredicate;
import com.deepway.adc.datamini.service.dto.query.TagScope;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.slf4j.LoggerFactory;
import org.yaml.snakeyaml.Yaml;

import java.io.InputStream;
import java.lang.reflect.Field;
import java.util.Properties;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * 区间查询渲染回归（A+B 方案，设计 §5 / §8.1）：
 * 统一宽表（三种行域 / 两列 OR / HAVING 复用）与 DWD tag_value_num 路径的 SQL 串与占位符下标，
 * 以及 builder fail-closed 保险丝（非法值抛 {@link ConditionValueInvalidException}，绝不静默丢条件）。
 */
class TaggingQueryBuilderTest {

    private static final DtRange DT_RANGE = new DtRange("20260101", "20260131");
    private static final String SPEED_COL = "CAST(frame_tags['tag_ego_speed'] AS DOUBLE)";

    private TaggingQueryBuilder taggingQueryBuilder;
    private TagFormRouter tagFormRouter;
    private TagScopeProperties tagScopeProperties;

    @BeforeEach
    void setUp() throws Exception {
        Map<String, EnumSet<TagScope>> scopeMap = new LinkedHashMap<>();
        scopeMap.put("tag_ego_speed", EnumSet.of(TagScope.FRAME));
        scopeMap.put("tag_ego_behavior", EnumSet.of(TagScope.EGO));
        scopeMap.put("tag_ego_weather", EnumSet.of(TagScope.EGO));
        scopeMap.put("tag_participant_type_vehicle", EnumSet.of(TagScope.TARGET));
        scopeMap.put("tag_participant_cycling", EnumSet.of(TagScope.TARGET));
        scopeMap.put("tag_participant_position", EnumSet.of(TagScope.TARGET));
        scopeMap.put("tag_participant_posture", EnumSet.of(TagScope.TARGET));
        scopeMap.put("tag_participant_speed", EnumSet.of(TagScope.FRAME));
        scopeMap.put("tag_participant_type_cycling", EnumSet.of(TagScope.TARGET));
        scopeMap.put("tag_participant_attr_position", EnumSet.of(TagScope.TARGET));
        scopeMap.put("tag_participant_attr_speed", EnumSet.of(TagScope.FRAME));
        scopeMap.put("tag_environment_weather", EnumSet.of(TagScope.EGO));
        scopeMap.put("tag_multi_scope", EnumSet.of(TagScope.EGO, TagScope.TARGET));

        taggingQueryBuilder = new TaggingQueryBuilder();
        setField(taggingQueryBuilder, "tagScopeRegistry", new StubTagScopeRegistry(scopeMap));
        SelectDbSchemaProperties schemaProperties = new SelectDbSchemaProperties();
        schemaProperties.setDws("dws");
        setField(taggingQueryBuilder, "selectDbSchemaProperties", schemaProperties);
        taggingQueryBuilder.initTableNames();
        // 块级布尔编译器（Phase 2）依赖：行域路由（因子分区判定）与灰度开关
        tagScopeProperties = new TagScopeProperties();
        tagFormRouter = new TagFormRouter();
        setField(tagFormRouter, "tagScopeRegistry", new StubTagScopeRegistry(scopeMap));
        setField(tagFormRouter, "tagScopeProperties", tagScopeProperties);
        setField(taggingQueryBuilder, "tagFormRouter", tagFormRouter);
        setField(taggingQueryBuilder, "tagScopeProperties", tagScopeProperties);
    }

    // ==================== 统一宽表：四种开闭组合 ====================

    @Test
    void shouldRenderClosedRangeObjectOnFrameColumnWithinEgoRowDomain() {
        TagSearchQuery query = renderUnified(singleGroup(between("tag_ego_speed", boundary(1, 10))));

        assertEquals(rowSelect(egoRowWrap(SPEED_COL + " BETWEEN #{query.tagValues[0]} AND #{query.tagValues[1]}")),
                query.tagWhereClause());
        assertEquals(List.of(1.0, 10.0), query.tagValues());
    }

    @Test
    void shouldRenderFourOpenCloseCombinationsFromSameLeaf() {
        assertRangeInner(boundary(1, 10),
                SPEED_COL + " BETWEEN #{query.tagValues[0]} AND #{query.tagValues[1]}");
        assertRangeInner(withFlag(boundary(1, 10), "maxInclusive", false),
                "(" + SPEED_COL + " >= #{query.tagValues[0]} AND " + SPEED_COL + " < #{query.tagValues[1]})");
        assertRangeInner(withFlag(boundary(1, 10), "minInclusive", false),
                "(" + SPEED_COL + " > #{query.tagValues[0]} AND " + SPEED_COL + " <= #{query.tagValues[1]})");
        assertRangeInner(withFlag(withFlag(boundary(1, 10), "minInclusive", false), "maxInclusive", false),
                "(" + SPEED_COL + " > #{query.tagValues[0]} AND " + SPEED_COL + " < #{query.tagValues[1]})");
    }

    @Test
    void shouldRenderLegacyArrayAliasAsClosedRange() {
        TagSearchQuery query = renderUnified(singleGroup(between("tag_ego_speed", List.of(1, 10))));

        assertEquals(rowSelect(egoRowWrap(SPEED_COL + " BETWEEN #{query.tagValues[0]} AND #{query.tagValues[1]}")),
                query.tagWhereClause());
        assertEquals(List.of(1.0, 10.0), query.tagValues());
    }

    // ==================== 统一宽表：两列 OR 与 HAVING 复用 ====================

    @Test
    void shouldIncrementPlaceholderIndexAcrossTwoColumnsOr() {
        TagSearchQuery query = taggingQueryBuilder.convertForUnified(
                List.of(new RowDomainGroup(TargetIdPredicate.NONE,
                        singleGroup(between("tag_multi_scope",
                                withFlag(withFlag(boundary(1, 10), "minInclusive", false), "maxInclusive", false))))),
                null, DirectionEnum.NEXT, true, 50, 0, DT_RANGE, null);

        String scene = "CAST(scene_tags['tag_multi_scope'] AS DOUBLE)";
        String extra = "CAST(extra_tags['tag_multi_scope'] AS DOUBLE)";
        String expected = rowSelect("(((" + scene + " > #{query.tagValues[0]} AND " + scene + " < #{query.tagValues[1]})"
                + " OR (" + extra + " > #{query.tagValues[2]} AND " + extra + " < #{query.tagValues[3]})))");

        assertEquals(expected, query.tagWhereClause());
        assertEquals(List.of(1.0, 10.0, 1.0, 10.0), query.tagValues());
    }

    @Test
    void shouldReuseRangeExpressionInWhereAndHavingForMultiRowDomainGroups() {
        ConditionGroupReqVO egoGroup = singleGroup(between("tag_ego_speed", boundary(1, 10)));
        ConditionGroupReqVO targetGroup = singleGroup(between("tag_participant_type_vehicle", boundary(2, 8)));

        TagSearchQuery query = taggingQueryBuilder.convertForUnified(
                List.of(new RowDomainGroup(TargetIdPredicate.IS_NULL, egoGroup),
                        new RowDomainGroup(TargetIdPredicate.IS_NOT_NULL, targetGroup)),
                null, DirectionEnum.NEXT, true, 50, 0, DT_RANGE, null);

        String clause = query.tagWhereClause();
        String egoExpr = egoRowWrap(SPEED_COL + " BETWEEN #{query.tagValues[0]} AND #{query.tagValues[1]}");
        String targetExpr = "(target_id IS NOT NULL AND (CAST(extra_tags['tag_participant_type_vehicle'] AS DOUBLE)"
                + " BETWEEN #{query.tagValues[2]} AND #{query.tagValues[3]}))";

        assertTrue(clause.startsWith("SELECT clip_id FROM dws.v_tag_result_frame WHERE 1==1"), clause);
        assertTrue(clause.contains("GROUP BY clip_id HAVING"), clause);
        assertEquals(2, countOccurrences(clause, egoExpr));
        assertEquals(2, countOccurrences(clause, targetExpr));
        // 核心不变量：占位符下标与 tagValues 数量严格一致，值只绑定一次
        assertEquals(List.of(1.0, 10.0, 2.0, 8.0), query.tagValues());
    }

    @Test
    void shouldPromoteSceneRangeConditionToOuterWhereForPureEgoGroup() {
        TagSearchQuery query = renderUnified(singleGroup(between("tag_ego_behavior", boundary(1, 10))));

        assertEquals(rowSelect("CAST(scene_tags['tag_ego_behavior'] AS DOUBLE)"
                + " BETWEEN #{query.tagValues[0]} AND #{query.tagValues[1]}"), query.tagWhereClause());
        assertEquals(List.of(1.0, 10.0), query.tagValues());
    }

    // ==================== 同组双叶子：行级 AND（坑 2 正确性边界） ====================

    @Test
    void shouldRenderTwoComparisonLeavesInSameGroupAsRowLevelAnd() {
        ConditionGroupReqVO group = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(leaf("tag_ego_speed", ConditionOperatorEnum.GTE, ConditionValueTypeEnum.NUMBER, 1),
                        leaf("tag_ego_speed", ConditionOperatorEnum.LTE, ConditionValueTypeEnum.NUMBER, 10)),
                List.of());

        TagSearchQuery query = renderUnified(group);

        // 同一行域组内、同一列的上下界渲染进同一行级谓词，与单叶子区间等价（跨组则语义不同，见 @Schema 契约）
        assertEquals(rowSelect(egoRowWrap(SPEED_COL + " >= #{query.tagValues[0]}"
                + " AND " + SPEED_COL + " <= #{query.tagValues[1]}")), query.tagWhereClause());
        assertEquals(List.of(1.0, 10.0), query.tagValues());
    }

    // ==================== 同组多叶子：组内跨行求交（两个目标物分两行存储，行级 AND 恒空） ====================

    @Test
    void shouldRenderSameGroupDifferentTagLeavesAsClipLevelIntersection() {
        // AND 组内 vehicle(小型车) + cycling(两轮骑行)：两个参与者标签分属不同目标物（宽表两行），
        // 行级 AND 同行共现恒空 → 叶子级跨行求交：WHERE 行级 OR 预过滤（只剪枝）+
        // GROUP BY clip_id HAVING 每条件 SUM(CASE WHEN …) > 0（AND 连接）
        ConditionGroupReqVO group = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(eq("tag_participant_type_vehicle", "小型车"),
                        eq("tag_participant_cycling", "两轮骑行")),
                List.of());

        TagSearchQuery query = taggingQueryBuilder.convertForUnified(
                List.of(new RowDomainGroup(TargetIdPredicate.IS_NOT_NULL, group)),
                null, DirectionEnum.NEXT, true, 50, 0, DT_RANGE, null);

        String clause = query.tagWhereClause();
        String vehicle = "extra_tags['tag_participant_type_vehicle'] = #{query.tagValues[0]}";
        String cycling = "extra_tags['tag_participant_cycling'] = #{query.tagValues[1]}";
        assertTrue(clause.startsWith("SELECT clip_id FROM dws.v_tag_result_frame WHERE 1==1"), clause);
        // 预过滤：行级 OR（只剪枝，不定语义）
        assertTrue(clause.contains("(target_id IS NOT NULL AND (" + vehicle + " OR " + cycling + "))"), clause);
        // HAVING：每条件独立断言（跨行求交语义，CASE WHEN 内不再额外包一层括号）
        assertTrue(clause.contains("GROUP BY clip_id HAVING ("
                + "SUM(CASE WHEN target_id IS NOT NULL AND (" + vehicle + ") THEN 1 ELSE 0 END) > 0"
                + " AND SUM(CASE WHEN target_id IS NOT NULL AND (" + cycling + ") THEN 1 ELSE 0 END) > 0)"), clause);
        // 值只绑定一次（预过滤与 HAVING 复用同一占位符）
        assertEquals(List.of("小型车", "两轮骑行"), query.tagValues());
    }

    @Test
    void shouldRenderOrCompositeAndBranchesAsClipLevelTreeMirror() {
        // (骑行∧小型车) OR (大型车∧骑行)：各 AND 分支内两标签分属不同目标物 →
        // 分支内叶子级跨行求交，HAVING 镜像树结构：
        // (SUM骑行>0 AND SUM小型车>0) OR (SUM大型车>0 AND SUM骑行>0)
        ConditionGroupReqVO smallBranch = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(eq("tag_participant_cycling", "两轮骑行"),
                        eq("tag_participant_type_vehicle", "小型车")), List.of());
        ConditionGroupReqVO largeBranch = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(eq("tag_participant_type_vehicle", "大型车"),
                        eq("tag_participant_cycling", "两轮骑行")), List.of());
        ConditionGroupReqVO composite = ConditionGroupReqVO.of(ConditionLogicEnum.OR,
                List.of(), List.of(smallBranch, largeBranch));

        TagSearchQuery query = taggingQueryBuilder.convertForUnified(
                List.of(new RowDomainGroup(TargetIdPredicate.IS_NOT_NULL, composite)),
                null, DirectionEnum.NEXT, true, 50, 0, DT_RANGE, null);

        String clause = query.tagWhereClause();
        String cycling0 = "extra_tags['tag_participant_cycling'] = #{query.tagValues[0]}";
        String vehicle1 = "extra_tags['tag_participant_type_vehicle'] = #{query.tagValues[1]}";
        String vehicle2 = "extra_tags['tag_participant_type_vehicle'] = #{query.tagValues[2]}";
        String cycling3 = "extra_tags['tag_participant_cycling'] = #{query.tagValues[3]}";
        assertTrue(clause.startsWith("SELECT clip_id FROM dws.v_tag_result_frame WHERE 1==1"), clause);
        assertTrue(clause.contains("GROUP BY clip_id HAVING (("
                + "SUM(CASE WHEN target_id IS NOT NULL AND (" + cycling0 + ") THEN 1 ELSE 0 END) > 0"
                + " AND SUM(CASE WHEN target_id IS NOT NULL AND (" + vehicle1 + ") THEN 1 ELSE 0 END) > 0)"
                + " OR (SUM(CASE WHEN target_id IS NOT NULL AND (" + vehicle2 + ") THEN 1 ELSE 0 END) > 0"
                + " AND SUM(CASE WHEN target_id IS NOT NULL AND (" + cycling3 + ") THEN 1 ELSE 0 END) > 0))"), clause);
        // 预过滤收集全部分支叶子；骑行在两分支各断言一次，但每叶子值只绑定一次（4 叶子 = 4 绑定）
        assertTrue(clause.contains("(target_id IS NOT NULL AND (" + cycling0 + " OR " + vehicle1
                + " OR " + vehicle2 + " OR " + cycling3 + "))"), clause);
        assertEquals(4, query.tagValues().size());
    }

    // ==================== 身份锚模型：单锚同行 / 平铺多锚切簇 / 嵌套组树镜像 ====================

    @Test
    void shouldRenderSingleIdentityAnchorWithAttributesAsRowLevelPredicate() {
        // 单锚（vehicle=小型车）+ 跟随属性（位置/姿态）：同一目标物行内共现 → 行级渲染即语义正确
        //（XML SELECT DISTINCT clip_id 去重后即「存在一行同时满足」），不产生 GROUP BY 子查询
        tagScopeProperties.setIdentityTagCodes(
                List.of("tag_participant_type_vehicle", "tag_participant_cycling"));
        ConditionGroupReqVO group = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(eq("tag_participant_type_vehicle", "小型车"),
                        eq("tag_participant_position", "位置A"),
                        eq("tag_participant_posture", "姿态X")),
                List.of());

        TagSearchQuery query = taggingQueryBuilder.convertForUnified(
                List.of(new RowDomainGroup(TargetIdPredicate.IS_NOT_NULL, group)),
                null, DirectionEnum.NEXT, true, 50, 0, DT_RANGE, null);

        assertEquals(rowSelect("(target_id IS NOT NULL AND (extra_tags['tag_participant_type_vehicle'] = #{query.tagValues[0]}"
                + " AND extra_tags['tag_participant_position'] = #{query.tagValues[1]}"
                + " AND extra_tags['tag_participant_posture'] = #{query.tagValues[2]}))"), query.tagWhereClause());
        assertEquals(List.of("小型车", "位置A", "姿态X"), query.tagValues());
    }

    @Test
    void shouldSplitFlatAnchorSequenceIntoClustersInConditionOrder() {
        // 平铺 [vehicle、位置A、姿态X、cycling、位置B、姿态Y]：锚叶子开启新簇、其后属性叶子顺序跟随
        // 最近左侧锚 → 簇内同行 AND、**簇间跨行 AND**（宽表一行仅承载一个目标物，两簇必分属不同行，
        // 每簇都需在 clip 的某行命中）：WHERE 单元 OR 预过滤（单元=簇内 AND 链，只剪枝）+ GROUP BY clip_id HAVING 逐簇 SUM>0 AND
        //（vehicle 的位置不错配到 cycling 行，同 field 属性叶子不再被归并成同行恒空单元）
        tagScopeProperties.setIdentityTagCodes(
                List.of("tag_participant_type_vehicle", "tag_participant_cycling"));
        ConditionGroupReqVO group = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(eq("tag_participant_type_vehicle", "小型车"),
                        eq("tag_participant_position", "位置A"),
                        eq("tag_participant_posture", "姿态X"),
                        eq("tag_participant_cycling", "两轮骑行"),
                        eq("tag_participant_position", "位置B"),
                        eq("tag_participant_posture", "姿态Y")),
                List.of());

        TagSearchQuery query = taggingQueryBuilder.convertForUnified(
                List.of(new RowDomainGroup(TargetIdPredicate.IS_NOT_NULL, group)),
                null, DirectionEnum.NEXT, true, 50, 0, DT_RANGE, null);

        String clause = query.tagWhereClause();
        String v0 = "extra_tags['tag_participant_type_vehicle'] = #{query.tagValues[0]}";
        String p1 = "extra_tags['tag_participant_position'] = #{query.tagValues[1]}";
        String po2 = "extra_tags['tag_participant_posture'] = #{query.tagValues[2]}";
        String c3 = "extra_tags['tag_participant_cycling'] = #{query.tagValues[3]}";
        String p4 = "extra_tags['tag_participant_position'] = #{query.tagValues[4]}";
        String po5 = "extra_tags['tag_participant_posture'] = #{query.tagValues[5]}";
        String whereOr = "(target_id IS NOT NULL AND ((" + v0 + " AND " + p1 + " AND " + po2
                + ") OR (" + c3 + " AND " + p4 + " AND " + po5 + ")))";
        String having = "(SUM(CASE WHEN target_id IS NOT NULL AND (" + v0 + " AND " + p1 + " AND " + po2
                + ") THEN 1 ELSE 0 END) > 0 AND SUM(CASE WHEN target_id IS NOT NULL AND (" + c3 + " AND " + p4
                + " AND " + po5 + ") THEN 1 ELSE 0 END) > 0)";
        assertEquals(clipSelect(whereOr, having), clause);
        // 6 叶子各绑定一次（同 field 的两个位置/姿态叶子占独立占位符，不归并）
        assertEquals(6, query.tagValues().size());
    }

    @Test
    void shouldRenderSameIdentityTagMultiValuesAsClipLevelAndPerCluster() {
        // 平铺 [vehicle=大型车、速度>1、位置前、vehicle=小型车、速度>2]：同一身份标签（vehicle）
        // 的两个取值簇——簇内「类型+属性」同行 AND，簇间跨行 AND（两个目标物各需在某行命中，
        // 属性跟随各自锚不错配）：WHERE 单元 OR 预过滤 + HAVING (大型车∧速度>1∧位置前) AND (小型车∧速度>2)
        enableIdentityAnchors();
        ConditionGroupReqVO group = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(eq("tag_participant_type_vehicle", "大型车"),
                        leaf("tag_participant_speed", ConditionOperatorEnum.GT,
                                ConditionValueTypeEnum.NUMBER, 1),
                        eq("tag_participant_position", "前"),
                        eq("tag_participant_type_vehicle", "小型车"),
                        leaf("tag_participant_speed", ConditionOperatorEnum.GT,
                                ConditionValueTypeEnum.NUMBER, 2)),
                List.of());

        TagSearchQuery query = taggingQueryBuilder.convertForUnified(
                List.of(new RowDomainGroup(TargetIdPredicate.IS_NOT_NULL, group)),
                null, DirectionEnum.NEXT, true, 50, 0, DT_RANGE, null);

        String clause = query.tagWhereClause();
        String vehicle0 = "extra_tags['tag_participant_type_vehicle'] = #{query.tagValues[0]}";
        String speed1 = "CAST(frame_tags['tag_participant_speed'] AS DOUBLE) > #{query.tagValues[1]}";
        String position2 = "extra_tags['tag_participant_position'] = #{query.tagValues[2]}";
        String vehicle3 = "extra_tags['tag_participant_type_vehicle'] = #{query.tagValues[3]}";
        String speed4 = "CAST(frame_tags['tag_participant_speed'] AS DOUBLE) > #{query.tagValues[4]}";
        String whereOr = "(target_id IS NOT NULL AND ((" + vehicle0 + " AND " + speed1 + " AND " + position2
                + ") OR (" + vehicle3 + " AND " + speed4 + ")))";
        String having = "(SUM(CASE WHEN target_id IS NOT NULL AND (" + vehicle0 + " AND " + speed1 + " AND " + position2
                + ") THEN 1 ELSE 0 END) > 0 AND SUM(CASE WHEN target_id IS NOT NULL AND (" + vehicle3 + " AND " + speed4
                + ") THEN 1 ELSE 0 END) > 0)";
        assertEquals(clipSelect(whereOr, having), clause);
        assertEquals(List.of("大型车", 1.0, "前", "小型车", 2.0), query.tagValues());
    }

    @Test
    void shouldAndAllIdentityGroupsAcrossDifferentTags() {
        // [vehicle=小型车、位置A、vehicle=大型车、位置B、cycling=两轮骑行]：每个身份叶子（及跟随
        // 属性）一组，组内同行 AND、**所有组间跨行 AND**（每个目标物都需在某行命中）：
        // WHERE 单元 OR 预过滤 + HAVING (小型车∧位置A) AND (大型车∧位置B) AND 骑行
        enableIdentityAnchors();
        ConditionGroupReqVO group = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(eq("tag_participant_type_vehicle", "小型车"),
                        eq("tag_participant_position", "位置A"),
                        eq("tag_participant_type_vehicle", "大型车"),
                        eq("tag_participant_position", "位置B"),
                        eq("tag_participant_cycling", "两轮骑行")),
                List.of());

        TagSearchQuery query = taggingQueryBuilder.convertForUnified(
                List.of(new RowDomainGroup(TargetIdPredicate.IS_NOT_NULL, group)),
                null, DirectionEnum.NEXT, true, 50, 0, DT_RANGE, null);

        String clause = query.tagWhereClause();
        String vehicle0 = "extra_tags['tag_participant_type_vehicle'] = #{query.tagValues[0]}";
        String position1 = "extra_tags['tag_participant_position'] = #{query.tagValues[1]}";
        String vehicle2 = "extra_tags['tag_participant_type_vehicle'] = #{query.tagValues[2]}";
        String position3 = "extra_tags['tag_participant_position'] = #{query.tagValues[3]}";
        String cycling4 = "extra_tags['tag_participant_cycling'] = #{query.tagValues[4]}";
        String whereOr = "(target_id IS NOT NULL AND ((" + vehicle0 + " AND " + position1
                + ") OR (" + vehicle2 + " AND " + position3 + ") OR " + cycling4 + "))";
        String having = "(SUM(CASE WHEN target_id IS NOT NULL AND (" + vehicle0 + " AND " + position1
                + ") THEN 1 ELSE 0 END) > 0 AND SUM(CASE WHEN target_id IS NOT NULL AND (" + vehicle2 + " AND " + position3
                + ") THEN 1 ELSE 0 END) > 0 AND SUM(CASE WHEN target_id IS NOT NULL AND (" + cycling4
                + ") THEN 1 ELSE 0 END) > 0)";
        assertEquals(clipSelect(whereOr, having), clause);
        assertEquals(List.of("小型车", "位置A", "大型车", "位置B", "两轮骑行"), query.tagValues());
    }

    @Test
    void shouldRenderNestedAndGroupInsideCrossDomainOrWithClusters() {
        tagScopeProperties.setCrossDomainOrEnabled(true);
        // 问题 3 场景：A OR (B AND C)——左结合协议下括号=组嵌套：顶层 [A, D]，D.joiner=OR，
        // D={AND, children:[B簇, C簇]}（B=vehicle簇，C=cycling簇）→ OR 复合组树镜像：
        // SUM(A)>0 OR ((SUM(B簇)>0) AND (SUM(C簇)>0))，簇内身份+属性同行共现
        tagScopeProperties.setIdentityTagCodes(
                List.of("tag_participant_type_vehicle", "tag_participant_cycling"));
        ConditionGroupReqVO clusterA = singleGroup(eq("tag_ego_weather", "晴天"));
        ConditionGroupReqVO clusterB = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(eq("tag_participant_type_vehicle", "小型车"),
                        eq("tag_participant_position", "位置A")), List.of());
        ConditionGroupReqVO clusterC = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(eq("tag_participant_cycling", "两轮骑行"),
                        eq("tag_participant_position", "位置B")), List.of());
        ConditionGroupReqVO clusterD = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(), List.of(clusterB, clusterC));
        clusterD.setJoiner(ConditionLogicEnum.OR);
        List<ConditionGroupReqVO> folded = new TagFilterFolder().fold(List.of(clusterA, clusterD));

        TagSearchQuery query = taggingQueryBuilder.convertForUnified(
                folded, tagFormRouter.splitByRowDomain(folded), null, DirectionEnum.NEXT, true, 50, 0, DT_RANGE, null);

        String clause = query.tagWhereClause();
        String weather = "scene_tags['tag_ego_weather'] = #{query.tagValues[0]}";
        String v1 = "extra_tags['tag_participant_type_vehicle'] = #{query.tagValues[1]}";
        String p2 = "extra_tags['tag_participant_position'] = #{query.tagValues[2]}";
        String c3 = "extra_tags['tag_participant_cycling'] = #{query.tagValues[3]}";
        String p4 = "extra_tags['tag_participant_position'] = #{query.tagValues[4]}";
        assertEquals(1, countOccurrences(clause, " UNION "), clause);
        String weatherBranch = clause.substring(0, clause.indexOf(" UNION "));
        assertTrue(weatherBranch.contains(weather), clause);
        assertFalse(weatherBranch.contains("target_id IS NOT NULL"), "晴天分支不能要求存在参与者");
        assertTrue(clause.contains("SUM(CASE WHEN (target_id IS NOT NULL AND (" + v1 + " AND " + p2
                + ")) THEN 1 ELSE 0 END) > 0"), clause);
        assertTrue(clause.contains("SUM(CASE WHEN (target_id IS NOT NULL AND (" + c3 + " AND " + p4
                + ")) THEN 1 ELSE 0 END) > 0"), clause);
        // 5 叶子各绑定一次（A/B/C 簇叶子全部进预过滤，值只绑定一次）
        assertEquals(5, query.tagValues().size());
    }

    @Test
    void shouldKeepLegacyFieldMergingWhenIdentityTagCodesEmpty() {
        // 清单为空（锚判定不生效）：平铺异 field 双叶子保持 field 归并独立单元（引入锚模型前行为）
        ConditionGroupReqVO group = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(eq("tag_participant_type_vehicle", "小型车"),
                        eq("tag_participant_cycling", "两轮骑行")),
                List.of());

        TagSearchQuery query = taggingQueryBuilder.convertForUnified(
                List.of(new RowDomainGroup(TargetIdPredicate.IS_NOT_NULL, group)),
                null, DirectionEnum.NEXT, true, 50, 0, DT_RANGE, null);

        String vehicle = "extra_tags['tag_participant_type_vehicle'] = #{query.tagValues[0]}";
        String cycling = "extra_tags['tag_participant_cycling'] = #{query.tagValues[1]}";
        assertTrue(query.tagWhereClause().contains("GROUP BY clip_id HAVING ("
                + "SUM(CASE WHEN target_id IS NOT NULL AND (" + vehicle + ") THEN 1 ELSE 0 END) > 0"
                + " AND SUM(CASE WHEN target_id IS NOT NULL AND (" + cycling + ") THEN 1 ELSE 0 END) > 0)"),
                query.tagWhereClause());
        assertEquals(List.of("小型车", "两轮骑行"), query.tagValues());
    }

    // ==================== fail-closed 保险丝 ====================

    @Test
    void shouldThrowFailClosedAndLogWarnWhenBetweenValueInvalid() {
        Logger builderLogger = (Logger) LoggerFactory.getLogger(TaggingQueryBuilder.class);
        ListAppender<ILoggingEvent> appender = new ListAppender<>();
        appender.start();
        builderLogger.addAppender(appender);
        try {
            ConditionValueInvalidException exception = assertThrows(ConditionValueInvalidException.class,
                    () -> renderUnified(singleGroup(between("tag_ego_speed", "1-10"))));

            assertTrue(exception.getMessage().startsWith("tag_ego_speed 的 value 必须为边界对象"),
                    exception.getMessage());
            assertTrue(appender.list.stream().anyMatch(event -> event.getLevel() == Level.WARN
                            && event.getFormattedMessage().contains("Invalid BETWEEN value for tag 'tag_ego_speed'")),
                    "fail-closed 分支必须记录 log.warn");
        } finally {
            builderLogger.detachAppender(appender);
            appender.stop();
        }
    }

    @Test
    void shouldThrowFailClosedWithLocatedDetailWhenMinGreaterThanMax() {
        ConditionValueInvalidException exception = assertThrows(ConditionValueInvalidException.class,
                () -> renderUnified(singleGroup(between("tag_ego_speed", boundary(10, 1)))));

        assertEquals("tag_ego_speed 的 value.min(10) 不能大于 value.max(1)", exception.getMessage());
    }

    // ==================== IN_ALL：值间 AND（clip 级逐值断言） ====================

    @Test
    void shouldRenderInAllLeafAsClipLevelPerValueAssertionsOnEgoRowDomain() {
        // EGO AND 平组内的多值 IN_ALL：不走 scene 外提快路径（值间 AND 是 clip 级跨行存在性语义），
        // 强制 clip 级——WHERE 值间 OR 预过滤 + HAVING 逐值 SUM>0 AND（只含部分值的 clip 被排除）
        TagSearchQuery query = renderUnified(singleGroup(inAll("tag_ego_weather", List.of("晴天", "雨天"))));

        String w0 = "scene_tags['tag_ego_weather'] = #{query.tagValues[0]}";
        String w1 = "scene_tags['tag_ego_weather'] = #{query.tagValues[1]}";
        assertEquals("SELECT clip_id FROM dws.v_tag_result_frame WHERE 1==1"
                + " AND ((target_id IS NULL AND (" + w0 + " OR " + w1 + ")))"
                + " GROUP BY clip_id HAVING ((SUM(CASE WHEN target_id IS NULL AND (" + w0
                + ") THEN 1 ELSE 0 END) > 0"
                + " AND SUM(CASE WHEN target_id IS NULL AND (" + w1 + ") THEN 1 ELSE 0 END) > 0))",
                query.tagWhereClause());
        assertEquals(List.of("晴天", "雨天"), query.tagValues());
    }

    @Test
    void shouldRenderTargetInAllLeafWithPerValueTargetRowAssertions() {
        // TARGET 行域多值 IN_ALL：逐值断言带 target_id 行域谓词（每个值都需在某参与者行出现）
        ConditionGroupReqVO group = singleGroup(inAll("tag_participant_type_vehicle", List.of("小型车", "大型车")));
        TagSearchQuery query = taggingQueryBuilder.convertForUnified(
                List.of(new RowDomainGroup(TargetIdPredicate.IS_NOT_NULL, group)),
                null, DirectionEnum.NEXT, true, 50, 0, DT_RANGE, null);

        String v0 = "extra_tags['tag_participant_type_vehicle'] = #{query.tagValues[0]}";
        String v1 = "extra_tags['tag_participant_type_vehicle'] = #{query.tagValues[1]}";
        assertEquals("SELECT clip_id FROM dws.v_tag_result_frame WHERE 1==1"
                + " AND ((target_id IS NOT NULL AND (" + v0 + " OR " + v1 + ")))"
                + " GROUP BY clip_id HAVING ((SUM(CASE WHEN target_id IS NOT NULL AND (" + v0
                + ") THEN 1 ELSE 0 END) > 0"
                + " AND SUM(CASE WHEN target_id IS NOT NULL AND (" + v1 + ") THEN 1 ELSE 0 END) > 0))",
                query.tagWhereClause());
        assertEquals(List.of("小型车", "大型车"), query.tagValues());
    }

    @Test
    void shouldRenderInAllAsIndependentAssertionBesideIdentityAnchor() {
        // IN_ALL 叶子 + 身份锚同组：IN_ALL 不并入身份簇同行链（同行 AND 会错压跨行存在性语义），
        // 逐值独立断言；身份簇（锚+跟随属性）仍同行 AND
        enableIdentityAnchors();
        ConditionGroupReqVO group = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(eq("tag_participant_type_vehicle", "小型车"),
                        eq("tag_participant_position", "位置A"),
                        inAll("tag_participant_cycling", List.of("两轮骑行", "三轮骑行"))),
                List.of());

        TagSearchQuery query = taggingQueryBuilder.convertForUnified(
                List.of(new RowDomainGroup(TargetIdPredicate.IS_NOT_NULL, group)),
                null, DirectionEnum.NEXT, true, 50, 0, DT_RANGE, null);

        String v0 = "extra_tags['tag_participant_type_vehicle'] = #{query.tagValues[0]}";
        String p1 = "extra_tags['tag_participant_position'] = #{query.tagValues[1]}";
        String c2 = "extra_tags['tag_participant_cycling'] = #{query.tagValues[2]}";
        String c3 = "extra_tags['tag_participant_cycling'] = #{query.tagValues[3]}";
        // 预过滤收集顺序：IN_ALL 逐值断言在循环内即时入列，身份簇单元在簇收口后入列（AND 可交换，仅顺序差异）
        String whereOr = "(target_id IS NOT NULL AND (" + c2 + " OR " + c3 + " OR (" + v0 + " AND " + p1 + ")))";
        String having = "(SUM(CASE WHEN target_id IS NOT NULL AND (" + v0 + " AND " + p1
                + ") THEN 1 ELSE 0 END) > 0"
                + " AND (SUM(CASE WHEN target_id IS NOT NULL AND (" + c2 + ") THEN 1 ELSE 0 END) > 0"
                + " AND SUM(CASE WHEN target_id IS NOT NULL AND (" + c3 + ") THEN 1 ELSE 0 END) > 0))";
        assertEquals(clipSelect(whereOr, having), query.tagWhereClause());
        assertEquals(List.of("小型车", "位置A", "两轮骑行", "三轮骑行"), query.tagValues());
    }

    @Test
    void shouldRenderInAllLeafInsideOrGroupAsWrappedAndBlock() {
        // OR 组内 IN_ALL 叶子：逐值断言树整体括号包裹为一个 OR 成员，普通叶子仍为独立 OR 成员
        ConditionGroupReqVO orGroup = ConditionGroupReqVO.of(ConditionLogicEnum.OR,
                List.of(inAll("tag_participant_cycling", List.of("两轮骑行", "三轮骑行")),
                        eq("tag_participant_type_vehicle", "小型车")), List.of());
        TagSearchQuery query = taggingQueryBuilder.convertForUnified(
                List.of(new RowDomainGroup(TargetIdPredicate.IS_NOT_NULL, orGroup)),
                null, DirectionEnum.NEXT, true, 50, 0, DT_RANGE, null);

        String c0 = "extra_tags['tag_participant_cycling'] = #{query.tagValues[0]}";
        String c1 = "extra_tags['tag_participant_cycling'] = #{query.tagValues[1]}";
        String v2 = "extra_tags['tag_participant_type_vehicle'] = #{query.tagValues[2]}";
        String whereOr = "(target_id IS NOT NULL AND (" + c0 + " OR " + c1 + " OR " + v2 + "))";
        String havingBlock = "(SUM(CASE WHEN target_id IS NOT NULL AND (" + c0 + ") THEN 1 ELSE 0 END) > 0"
                + " AND SUM(CASE WHEN target_id IS NOT NULL AND (" + c1 + ") THEN 1 ELSE 0 END) > 0)"
                + " OR SUM(CASE WHEN target_id IS NOT NULL AND (" + v2 + ") THEN 1 ELSE 0 END) > 0";
        assertEquals(clipSelect(whereOr, "(" + havingBlock + ")"), query.tagWhereClause());
        assertEquals(List.of("两轮骑行", "三轮骑行", "小型车"), query.tagValues());
    }

    @Test
    void shouldRenderMultiScopeInAllLeafOrAcrossColumnsPerValue() {
        // 多范围 tagCode（scene+extra 两列）：逐值断言 OR 覆盖全部可能列（值可能落在任一列的行上），
        // 每列独立绑定值（占位符数 = 值数 × 列数）
        TagSearchQuery query = taggingQueryBuilder.convertForUnified(
                List.of(new RowDomainGroup(TargetIdPredicate.NONE,
                        singleGroup(inAll("tag_multi_scope", List.of("甲", "乙"))))),
                null, DirectionEnum.NEXT, true, 50, 0, DT_RANGE, null);

        String unit0 = "(scene_tags['tag_multi_scope'] = #{query.tagValues[0]}"
                + " OR extra_tags['tag_multi_scope'] = #{query.tagValues[1]})";
        String unit1 = "(scene_tags['tag_multi_scope'] = #{query.tagValues[2]}"
                + " OR extra_tags['tag_multi_scope'] = #{query.tagValues[3]})";
        assertEquals("SELECT clip_id FROM dws.v_tag_result_frame WHERE 1==1"
                + " AND ((" + unit0 + " OR " + unit1 + "))"
                + " GROUP BY clip_id HAVING ((SUM(CASE WHEN " + unit0 + " THEN 1 ELSE 0 END) > 0"
                + " AND SUM(CASE WHEN " + unit1 + " THEN 1 ELSE 0 END) > 0))", query.tagWhereClause());
        assertEquals(List.of("甲", "甲", "乙", "乙"), query.tagValues());
    }

    @Test
    void shouldRenderSingleValueInAllAsScenePromotedRowLevel() {
        // 单值 IN_ALL：语义退化为「该值存在」（等价 CONTAINS），保持 EGO scene 外提行级渲染
        TagSearchQuery query = renderUnified(singleGroup(inAll("tag_ego_weather", List.of("晴天"))));

        assertEquals(rowSelect("scene_tags['tag_ego_weather'] = #{query.tagValues[0]}"), query.tagWhereClause());
        assertFalse(query.tagWhereClause().contains("GROUP BY"), query.tagWhereClause());
        assertEquals(List.of("晴天"), query.tagValues());
    }

    @Test
    void shouldFailClosedOnInvalidInAllValueOnFrame() {
        // 空 List / null / 非 List 标量 → fail-closed 抛 ConditionValueInvalidException，错误信息含 field 名
        for (Object invalid : java.util.Arrays.asList(List.of(), null, "晴天")) {
            ConditionValueInvalidException ex = assertThrows(ConditionValueInvalidException.class,
                    () -> renderUnified(singleGroup(leaf("tag_ego_weather", ConditionOperatorEnum.IN_ALL,
                            ConditionValueTypeEnum.STRING, invalid))));
            assertTrue(ex.getMessage().startsWith("tag_ego_weather 的 IN_ALL 条件值必须为非空 List"),
                    ex.getMessage());
        }
    }

    private static ConditionReqVO inAll(String field, List<Object> value) {
        return leaf(field, ConditionOperatorEnum.IN_ALL, ConditionValueTypeEnum.STRING, value);
    }

    // ==================== NOT_IN_ALL：全称否定（必须有该标签 + clip 级零命中） ====================

    @Test
    void shouldRenderNotInAllLeafAsPresentAndZeroHitAssertions() {
        // 必须有该标签：存在性断言 + 零命中断言；预过滤为标签存在行（无标签行不可能是违规行）
        TagSearchQuery query = taggingQueryBuilder.convertForUnified(
                List.of(new RowDomainGroup(TargetIdPredicate.IS_NULL,
                        singleGroup(notInAll("tag_ego_weather", List.of("晴天", "雨天"))))),
                null, DirectionEnum.NEXT, true, 50, 0, DT_RANGE, null);

        String present = "scene_tags['tag_ego_weather'] IS NOT NULL";
        String hit = "scene_tags['tag_ego_weather'] IN (#{query.tagValues[0]}, #{query.tagValues[1]})";
        assertEquals(clipSelect("(target_id IS NULL AND (" + present + "))",
                        "((SUM(CASE WHEN target_id IS NULL AND (" + present + ") THEN 1 ELSE 0 END) > 0"
                                + " AND SUM(CASE WHEN target_id IS NULL AND (" + hit + ") THEN 1 ELSE 0 END) = 0))"),
                query.tagWhereClause());
        assertEquals(List.of("晴天", "雨天"), query.tagValues());
    }

    @Test
    void shouldPrefilterPositiveAndPresentRowsWhenNotInAllCoexists() {
        // NOT_IN_ALL 与普通叶子同 AND 组：普通叶子为存在性断言，全称否定为存在性 + 零命中断言；
        // 预过滤 = 正向断言行 ∪ 标签存在行（无标签行不可能是违规行，可安全剪枝）
        ConditionGroupReqVO group = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(eq("tag_ego_behavior", "变道"),
                        notInAll("tag_ego_weather", List.of("晴天", "雨天"))),
                List.of());
        TagSearchQuery query = taggingQueryBuilder.convertForUnified(
                List.of(new RowDomainGroup(TargetIdPredicate.IS_NULL, group)),
                null, DirectionEnum.NEXT, true, 50, 0, DT_RANGE, null);

        String behavior = "scene_tags['tag_ego_behavior'] = #{query.tagValues[0]}";
        String present = "scene_tags['tag_ego_weather'] IS NOT NULL";
        String hit = "scene_tags['tag_ego_weather'] IN (#{query.tagValues[1]}, #{query.tagValues[2]})";
        assertEquals(clipSelect("(target_id IS NULL AND (" + behavior + " OR " + present + "))",
                        "(SUM(CASE WHEN target_id IS NULL AND (" + behavior + ") THEN 1 ELSE 0 END) > 0"
                                + " AND (SUM(CASE WHEN target_id IS NULL AND (" + present + ") THEN 1 ELSE 0 END) > 0"
                                + " AND SUM(CASE WHEN target_id IS NULL AND (" + hit + ") THEN 1 ELSE 0 END) = 0))"),
                query.tagWhereClause());
        assertEquals(List.of("变道", "晴天", "雨天"), query.tagValues());
    }

    @Test
    void shouldForceClipLevelForSingleValueNotInAll() {
        // 单值 NOT_IN_ALL 仍是全称语义（标签存在且所有行都不等于该值），不可退化为行级 NOT_IN 的存在性
        TagSearchQuery query = taggingQueryBuilder.convertForUnified(
                List.of(new RowDomainGroup(TargetIdPredicate.IS_NOT_NULL,
                        singleGroup(notInAll("tag_participant_type_vehicle", List.of("小型车"))))),
                null, DirectionEnum.NEXT, true, 50, 0, DT_RANGE, null);

        String present = "extra_tags['tag_participant_type_vehicle'] IS NOT NULL";
        String hit = "extra_tags['tag_participant_type_vehicle'] IN (#{query.tagValues[0]})";
        assertEquals(clipSelect("(target_id IS NOT NULL AND (" + present + "))",
                        "((SUM(CASE WHEN target_id IS NOT NULL AND (" + present + ") THEN 1 ELSE 0 END) > 0"
                                + " AND SUM(CASE WHEN target_id IS NOT NULL AND (" + hit + ") THEN 1 ELSE 0 END) = 0))"),
                query.tagWhereClause());
        assertEquals(List.of("小型车"), query.tagValues());
    }

    @Test
    void shouldRenderMultiScopeNotInAllHitAcrossColumns() {
        // 多范围 tagCode：存在性与正命中谓词覆盖全部可能列，每列独立绑定值
        TagSearchQuery query = taggingQueryBuilder.convertForUnified(
                List.of(new RowDomainGroup(TargetIdPredicate.NONE,
                        singleGroup(notInAll("tag_multi_scope", List.of("甲", "乙"))))),
                null, DirectionEnum.NEXT, true, 50, 0, DT_RANGE, null);

        String present = "(scene_tags['tag_multi_scope'] IS NOT NULL OR extra_tags['tag_multi_scope'] IS NOT NULL)";
        String hit = "(scene_tags['tag_multi_scope'] IN (#{query.tagValues[0]}, #{query.tagValues[1]})"
                + " OR extra_tags['tag_multi_scope'] IN (#{query.tagValues[2]}, #{query.tagValues[3]}))";
        assertEquals(clipSelect("(" + present + ")",
                        "((SUM(CASE WHEN " + present + " THEN 1 ELSE 0 END) > 0"
                                + " AND SUM(CASE WHEN " + hit + " THEN 1 ELSE 0 END) = 0))"),
                query.tagWhereClause());
        assertEquals(List.of("甲", "乙", "甲", "乙"), query.tagValues());
    }

    @Test
    void shouldPairNotInAllAssertionsInsideOrGroup() {
        // OR 组内 NOT_IN_ALL：存在性 + 零命中断言必须成对 AND 包裹为单个 OR 成员，
        // 拆散后存在性守卫会被 OR 短路——标签缺失的 clip（SUM(hit)=0 空真）与
        // 命中列表的 clip（SUM(present)>0 为真）都会误召回
        ConditionGroupReqVO group = ConditionGroupReqVO.of(ConditionLogicEnum.OR,
                List.of(eq("tag_ego_behavior", "变道"),
                        notInAll("tag_ego_weather", List.of("晴天", "雨天"))),
                List.of());
        TagSearchQuery query = taggingQueryBuilder.convertForUnified(
                List.of(new RowDomainGroup(TargetIdPredicate.IS_NULL, group)),
                null, DirectionEnum.NEXT, true, 50, 0, DT_RANGE, null);

        String behavior = "scene_tags['tag_ego_behavior'] = #{query.tagValues[0]}";
        String present = "scene_tags['tag_ego_weather'] IS NOT NULL";
        String hit = "scene_tags['tag_ego_weather'] IN (#{query.tagValues[1]}, #{query.tagValues[2]})";
        assertEquals(clipSelect("(target_id IS NULL AND (" + behavior + " OR " + present + "))",
                        "(SUM(CASE WHEN target_id IS NULL AND (" + behavior + ") THEN 1 ELSE 0 END) > 0"
                                + " OR (SUM(CASE WHEN target_id IS NULL AND (" + present + ") THEN 1 ELSE 0 END) > 0"
                                + " AND SUM(CASE WHEN target_id IS NULL AND (" + hit + ") THEN 1 ELSE 0 END) = 0))"),
                query.tagWhereClause());
        assertEquals(List.of("变道", "晴天", "雨天"), query.tagValues());
    }

    @Test
    void shouldFailClosedOnInvalidNotInAllValueOnFrame() {
        // 空 List / null / 非 List 标量 → fail-closed 抛 ConditionValueInvalidException，错误信息含 field 名
        for (Object invalid : java.util.Arrays.asList(List.of(), null, "晴天")) {
            ConditionValueInvalidException ex = assertThrows(ConditionValueInvalidException.class,
                    () -> renderUnified(singleGroup(leaf("tag_ego_weather", ConditionOperatorEnum.NOT_IN_ALL,
                            ConditionValueTypeEnum.STRING, invalid))));
            assertTrue(ex.getMessage().startsWith("tag_ego_weather 的 NOT_IN_ALL 条件值必须为非空 List"),
                    ex.getMessage());
        }
    }

    private static ConditionReqVO notInAll(String field, List<Object> value) {
        return leaf(field, ConditionOperatorEnum.NOT_IN_ALL, ConditionValueTypeEnum.STRING, value);
    }

    // ==================== 块级布尔编译器（Phase 2：跨行域组间 OR → clip 集合布尔代数，设计文档 §5） ====================

    @Test
    void blockCompiler_andAllLeavesDegradesToLegacyClauseByteIdentical() {
        // §6 回归基线：AND 全叶子主路径（无跨行域块）开关开启时与现状渲染路径逐字符一致
        ConditionGroupReqVO egoGroup = singleGroup(between("tag_ego_speed", boundary(1, 10)));
        ConditionGroupReqVO targetGroup = singleGroup(between("tag_participant_type_vehicle", boundary(2, 8)));
        List<ConditionGroupReqVO> folded = List.of(egoGroup, targetGroup);
        List<RowDomainGroup> rowDomainGroups = List.of(
                new RowDomainGroup(TargetIdPredicate.IS_NULL, egoGroup),
                new RowDomainGroup(TargetIdPredicate.IS_NOT_NULL, targetGroup));
        tagScopeProperties.setCrossDomainOrEnabled(true);

        TagSearchQuery withFlag = taggingQueryBuilder.convertForUnified(
                folded, rowDomainGroups, null, DirectionEnum.NEXT, true, 50, 0, DT_RANGE, null);
        TagSearchQuery legacy = taggingQueryBuilder.convertForUnified(
                rowDomainGroups, null, DirectionEnum.NEXT, true, 50, 0, DT_RANGE, null);

        assertEquals(legacy.tagWhereClause(), withFlag.tagWhereClause());
        assertEquals(legacy.tagValues(), withFlag.tagValues());
    }

    @Test
    void blockCompiler_crossDomainOrCompilesToUnionAndIntersection() {
        // §5.9：(晴天(EGO) OR 小型车(TARGET)) AND 两轮骑行(TARGET)
        // → S晴天 ∪ S小型车（UNION），再与两轮骑行单扫描集合 clip_id IN 交
        ConditionGroupReqVO weather = singleGroup(eq("tag_ego_weather", "晴天"));
        ConditionGroupReqVO vehicle = singleGroup(eq("tag_participant_type_vehicle", "小型车"));
        ConditionGroupReqVO cycling = singleGroup(eq("tag_participant_cycling", "两轮骑行"));
        ConditionGroupReqVO orComposite = ConditionGroupReqVO.of(ConditionLogicEnum.OR, List.of(), List.of(weather, vehicle));
        List<ConditionGroupReqVO> folded = List.of(orComposite, cycling);
        tagScopeProperties.setCrossDomainOrEnabled(true);

        TagSearchQuery query = taggingQueryBuilder.convertForUnified(
                folded, tagFormRouter.splitByRowDomain(folded), null, DirectionEnum.NEXT, true, 50, 0, DT_RANGE, null);

        String clause = query.tagWhereClause();
        assertEquals(1, countOccurrences(clause, " UNION "), clause);
        assertTrue(clause.contains(") t_or"), clause);
        // scene 条件（晴天）留在 UNION 分支子查询内部，不得外提到并集外层（§5.4）
        assertTrue(clause.contains("scene_tags['tag_ego_weather']"), clause);
        assertTrue(clause.indexOf("scene_tags['tag_ego_weather']") < clause.indexOf(" UNION "), clause);
        // TARGET 分支与单扫描因子带参与者行域谓词
        assertTrue(clause.contains("target_id IS NOT NULL"), clause);
        // 三个叶子条件各绑定一次（值只绑定一次不变量）
        assertEquals(3, query.tagValues().size());
    }

    @Test
    void blockCompiler_sameDomainOrBlockRendersInSingleScanSubquery() {
        // 同行域 OR 不升 UNION（§5.2）：(小型车 OR 两轮骑行)(TARGET) 与 晴天(EGO) 合并进
        // scene 外提后直接与参与者 OR 谓词 AND，不需要聚合子查询
        ConditionGroupReqVO vehicle = singleGroup(eq("tag_participant_type_vehicle", "小型车"));
        ConditionGroupReqVO cycling = singleGroup(eq("tag_participant_cycling", "两轮骑行"));
        ConditionGroupReqVO orComposite = ConditionGroupReqVO.of(ConditionLogicEnum.OR, List.of(), List.of(vehicle, cycling));
        ConditionGroupReqVO weather = singleGroup(eq("tag_ego_weather", "晴天"));
        List<ConditionGroupReqVO> folded = List.of(orComposite, weather);
        tagScopeProperties.setCrossDomainOrEnabled(true);

        TagSearchQuery query = taggingQueryBuilder.convertForUnified(
                folded, tagFormRouter.splitByRowDomain(folded), null, DirectionEnum.NEXT, true, 50, 0, DT_RANGE, null);

        String clause = query.tagWhereClause();
        assertEquals(0, countOccurrences(clause, " UNION "), clause);
        assertTrue(clause.contains("scene_tags['tag_ego_weather']"), clause);
        assertTrue(clause.contains("extra_tags['tag_participant_type_vehicle']"), clause);
        assertTrue(clause.contains("extra_tags['tag_participant_cycling']"), clause);
        assertTrue(clause.contains(" OR "), clause);
        assertFalse(clause.contains("GROUP BY clip_id HAVING"), clause);
    }

    @Test
    void blockCompiler_childrenNestedCrossDomainOrCompilesToUnion() {
        // §5.9 入参形式：不新增 joiner，用 children 嵌套树表达 (晴天 OR 小型车) AND 两轮骑行
        ConditionGroupReqVO nested = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(eq("tag_participant_cycling", "两轮骑行")),
                List.of(ConditionGroupReqVO.of(ConditionLogicEnum.OR,
                        List.of(eq("tag_ego_weather", "晴天"),
                                eq("tag_participant_type_vehicle", "小型车")),
                        List.of())));
        List<ConditionGroupReqVO> folded = List.of(nested);
        tagScopeProperties.setCrossDomainOrEnabled(true);

        TagSearchQuery query = taggingQueryBuilder.convertForUnified(
                folded, tagFormRouter.splitByRowDomain(folded), null, DirectionEnum.NEXT, true, 50, 0, DT_RANGE, null);

        String clause = query.tagWhereClause();
        assertEquals(1, countOccurrences(clause, " UNION "), clause);
        assertTrue(clause.contains(") t_or"), clause);
        // AND 组因子分堆：单扫描因子为基座 + 独立 UNION 因子 IN 交（§5.2 AndNode）
        assertTrue(clause.contains(") t_and"), clause);
    }

    @Test
    void blockCompiler_switchOffKeepsLegacyRenderingPath() {
        // 开关关闭（默认灰度）：即使折叠树含跨行域 OR 也走现状渲染路径（跨行域由校验层拒绝，
        // 编译器不拆 UNION；此处回归现状行为不变）
        ConditionGroupReqVO weather = singleGroup(eq("tag_ego_weather", "晴天"));
        ConditionGroupReqVO vehicle = singleGroup(eq("tag_participant_type_vehicle", "小型车"));
        ConditionGroupReqVO orComposite = ConditionGroupReqVO.of(ConditionLogicEnum.OR, List.of(), List.of(weather, vehicle));
        List<ConditionGroupReqVO> folded = List.of(orComposite);

        TagSearchQuery query = taggingQueryBuilder.convertForUnified(
                folded, tagFormRouter.splitByRowDomain(folded), null, DirectionEnum.NEXT, true, 50, 0, DT_RANGE, null);

        assertEquals(0, countOccurrences(query.tagWhereClause(), " UNION "), query.tagWhereClause());
    }

    // ==================== 入口归一化、身份簇和集合编译联动回归 ====================

    @Test
    void shouldKeepIdentityAndAttributesTogetherBesideCrossDomainOr() {
        enableIdentityAnchors();
        tagScopeProperties.setCrossDomainOrEnabled(true);
        ConditionGroupReqVO group = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(eq("tag_participant_type_vehicle", "小型车"), eq("tag_participant_position", "位置A")),
                List.of(ConditionGroupReqVO.of(ConditionLogicEnum.OR,
                        List.of(eq("tag_ego_weather", "晴天"), eq("tag_participant_cycling", "两轮骑行")), List.of())));

        TagSearchQuery query = renderThroughNormalization(List.of(group));

        String clause = query.tagWhereClause();
        assertTrue(clause.contains("extra_tags['tag_participant_type_vehicle'] = #{query.tagValues[0]}"
                + " AND extra_tags['tag_participant_position'] = #{query.tagValues[1]}"), clause);
        assertEquals(1, countOccurrences(clause, " UNION "), clause);
        assertEquals(List.of("小型车", "位置A", "晴天", "两轮骑行"), query.tagValues());
    }

    @Test
    void shouldKeepDefaultAndExplicitAndAndIgnoredFirstJoinerEquivalent() {
        ConditionReqVO behavior = withPath(eq("tag_ego_behavior", "X"), "cate_ego.behavior");
        ConditionReqVO speed = withPath(leaf("tag_ego_speed", ConditionOperatorEnum.EQ,
                ConditionValueTypeEnum.NUMBER, 30), "cate_ego.speed");
        ConditionGroupReqVO group = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(behavior, speed, eq("tag_participant_type_vehicle", "小型车")), List.of());
        TagSearchQuery implicit = renderThroughNormalization(List.of(group));
        for (ConditionLogicEnum joiner : ConditionLogicEnum.values()) {
            group.setJoiner(joiner);
            TagSearchQuery explicit = renderThroughNormalization(List.of(group));
            assertEquals(implicit.tagWhereClause(), explicit.tagWhereClause(), joiner.name());
            assertEquals(implicit.tagValues(), explicit.tagValues());
        }
        String clause = implicit.tagWhereClause();
        assertTrue(clause.contains("target_id IS NULL AND (" + SPEED_COL), clause);
        assertFalse(clause.contains("target_id IS NOT NULL AND (" + SPEED_COL), clause);
    }

    @Test
    void shouldKeepFrameAttributesWithTheirOriginalIdentityAfterNormalization() {
        enableIdentityAnchors();
        ConditionGroupReqVO group = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(withPath(eq("tag_participant_type_vehicle", "小型车"), "cate_participant.vehicle"),
                        withPath(leaf("tag_participant_speed", ConditionOperatorEnum.EQ,
                                ConditionValueTypeEnum.NUMBER, 30), "cate_participant.speed"),
                        withPath(eq("tag_participant_cycling", "两轮骑行"), "cate_participant.cycling"),
                        withPath(leaf("tag_participant_speed", ConditionOperatorEnum.EQ,
                                ConditionValueTypeEnum.NUMBER, 5), "cate_participant.speed"),
                        eq("tag_ego_weather", "晴天")), List.of());

        TagSearchQuery query = renderThroughNormalization(List.of(group));

        String clause = query.tagWhereClause();
        assertEquals(List.of("小型车", "30", "两轮骑行", "5", "晴天"), query.tagValues());
        String v0 = "extra_tags['tag_participant_type_vehicle'] = #{query.tagValues[0]}";
        String speed1 = "CAST(frame_tags['tag_participant_speed'] AS DOUBLE) = #{query.tagValues[1]}";
        String cycling2 = "extra_tags['tag_participant_cycling'] = #{query.tagValues[2]}";
        String speed3 = "CAST(frame_tags['tag_participant_speed'] AS DOUBLE) = #{query.tagValues[3]}";
        // 两身份簇（vehicle+speed / cycling+speed）→ 跨行 AND：属性跟随各自锚，WHERE 单元 OR 预过滤 + HAVING 逐簇 AND
        assertEquals("SELECT clip_id FROM dws.v_tag_result_frame WHERE 1==1"
                + " AND scene_tags['tag_ego_weather'] = #{query.tagValues[4]}"
                + " AND ((target_id IS NOT NULL AND ((" + v0 + " AND " + speed1 + ") OR (" + cycling2 + " AND " + speed3 + "))))"
                + " GROUP BY clip_id HAVING (SUM(CASE WHEN target_id IS NOT NULL AND (" + v0 + " AND " + speed1
                + ") THEN 1 ELSE 0 END) > 0 AND SUM(CASE WHEN target_id IS NOT NULL AND (" + cycling2 + " AND " + speed3
                + ") THEN 1 ELSE 0 END) > 0)", clause);
        assertEquals("tag_participant_speed", group.getConditions().get(1).getField(), "不得修改原始入参");
    }

    @Test
    void shouldResolveEachChildRowDomainInsideAndContainer() {
        ConditionGroupReqVO ego = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(withPath(eq("tag_ego_behavior", "X"), "cate_ego.behavior"),
                        withPath(leaf("tag_ego_speed", ConditionOperatorEnum.EQ,
                                ConditionValueTypeEnum.NUMBER, 30), "cate_ego.speed")), List.of());
        ConditionGroupReqVO target = singleGroup(eq("tag_participant_type_vehicle", "小型车"));
        TagSearchQuery flat = renderThroughNormalization(List.of(ego, target));
        TagSearchQuery nested = renderThroughNormalization(List.of(
                ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(), List.of(ego, target))));

        assertEquals(flat.tagWhereClause(), nested.tagWhereClause());
        assertEquals(flat.tagValues(), nested.tagValues());
    }

    /**
     * 宽表 dt 分区列当前环境不可用：每个扫描分支与 XML 外层骨架均带 1==1 占位，
     * 不得出现 dt 谓词/参数绑定；分页与 count 筛选保持对齐。
     * 宽表 dt 就绪后本测试需改回断言 {@code dt BETWEEN} 出现次数。
     */
    @Test
    void shouldKeepDtPlaceholderInEveryUnionScanAndPageCountFiltersAligned() throws Exception {
        tagScopeProperties.setCrossDomainOrEnabled(true);
        List<ConditionGroupReqVO> folded = List.of(ConditionGroupReqVO.of(ConditionLogicEnum.OR,
                List.of(eq("tag_ego_weather", "晴天"), eq("tag_participant_type_vehicle", "小型车")), List.of()),
                singleGroup(eq("tag_participant_cycling", "两轮骑行")));
        DatasetRefReqVO dataset = new DatasetRefReqVO();
        dataset.setDatasetId(1L);
        dataset.setVersionId(2L);
        TagSearchQuery page = taggingQueryBuilder.convertForUnified(folded, tagFormRouter.splitByRowDomain(folded),
                "clip-100", DirectionEnum.PREV, false, 30, 0, DT_RANGE, dataset);
        TagSearchQuery count = taggingQueryBuilder.convertForUnified(folded, tagFormRouter.splitByRowDomain(folded),
                null, null, false, 0, 0, DT_RANGE, dataset);

        assertEquals(page.tagWhereClause(), count.tagWhereClause());
        assertEquals(page.tagValues(), count.tagValues());
        // 三个宽表扫描分支（UNION 各一个 + 独立簇一个）各自占位
        assertEquals(3, countOccurrences(page.tagWhereClause(), " WHERE 1==1"), page.tagWhereClause());
        assertFalse(page.tagWhereClause().contains("dt BETWEEN"), page.tagWhereClause());
        BoundSql pageSql = mapperSql("tagSearchClipUnified", page);
        BoundSql countSql = mapperSql("tagSearchCountUnified", count);
        for (BoundSql sql : List.of(pageSql, countSql)) {
            // 外层骨架 1 次 + 内层 3 次
            assertEquals(4, countOccurrences(sql.getSql(), "1==1"), sql.getSql());
            assertFalse(sql.getSql().contains("dt BETWEEN"), sql.getSql());
            assertTrue(sql.getSql().contains("dataset_id = ?"), sql.getSql());
            assertTrue(sql.getSql().contains("version_id = ?"), sql.getSql());
            assertFalse(sql.getParameterMappings().stream()
                    .anyMatch(p -> p.getProperty().startsWith("query.dt")), sql.getSql());
        }
        assertTrue(pageSql.getSql().contains("clip_id < ?"), pageSql.getSql());
        assertTrue(pageSql.getSql().contains("ORDER BY clip_id DESC"), pageSql.getSql());
        assertFalse(countSql.getSql().contains("LIMIT"), countSql.getSql());
        assertFalse(countSql.getParameterMappings().stream().anyMatch(p -> p.getProperty().equals("query.cursor")));
    }

    @Test
    void shouldRenderIdentityAndAsClipLevelSubqueryAndRejectMissingDt() {
        enableIdentityAnchors();
        List<ConditionGroupReqVO> groups = List.of(ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(eq("tag_participant_type_vehicle", "小型车"),
                        eq("tag_participant_cycling", "两轮骑行")), List.of()));
        TagSearchQuery query = renderThroughNormalization(groups);
        String clause = query.tagWhereClause();
        // 两身份簇 → 跨行 AND：完整单扫描 SELECT（内含 GROUP BY clip_id HAVING 逐簇 SUM>0 AND）
        assertTrue(clause.startsWith("SELECT clip_id FROM dws.v_tag_result_frame WHERE 1==1"), clause);
        assertTrue(clause.contains("GROUP BY clip_id HAVING"), clause);
        assertTrue(clause.contains(") THEN 1 ELSE 0 END) > 0 AND SUM(CASE WHEN"), clause);
        assertFalse(clause.contains("dt BETWEEN"), clause);
        assertThrows(IllegalStateException.class, () -> taggingQueryBuilder.convertForUnified(
                groups, tagFormRouter.splitByRowDomain(groups), null, null, false, 20, 0, null, null));
    }

    /**
     * dataset 预热状态过滤（完整 SELECT 路径）：dataset 子查询内追加 item_type='CLIP'、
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

        TagSearchQuery query = taggingQueryBuilder.convertForUnified(
                null, List.of(new RowDomainGroup(TargetIdPredicate.IS_NULL,
                        singleGroup(eq("tag_ego_weather", "晴天")))),
                null, DirectionEnum.NEXT, true, 50, 0, DT_RANGE, dataset);

        String clause = query.tagWhereClause();
        assertTrue(clause.contains(
                " AND clip_id IN (SELECT item_no FROM dws.`ads_dm_dataset_item` WHERE dataset_id = #{query.datasetId}"
                        + " AND version_id = #{query.versionId} AND item_type = 'CLIP'"), clause);
        assertTrue(clause.contains(" AND preheat_status IN (#{query.tagValues[1]}, #{query.tagValues[2]})"), clause);
        assertTrue(clause.contains(" AND (get_json_string(gt_preheat_status, CONCAT('$.', #{query.tagValues[3]}, '.status'))"
                + " IN (#{query.tagValues[4]})"
                + " OR get_json_string(gt_preheat_status, CONCAT('$.', #{query.tagValues[5]}, '.status'))"
                + " IN (#{query.tagValues[6]}, #{query.tagValues[7]}))"), clause);
        // 绑定值顺序：tag 条件 1 个 + clip 预热 2 个 + GT 项（labelType 与 statuses 依次）
        assertEquals(List.of("晴天", "PENDING", "RUNNING", "occ", "RUNNING", "od", "PENDING", "FAILED"),
                query.tagValues());
    }

    /**
     * dataset 版本增量过滤（完整 SELECT 路径）：onlyVersionIncrement=true 时 dataset 子查询内
     * 追加 create_time > 版本发布时间（绑定 query.versionReleaseTime，不进入 tagValues）；
     * 标记为 false/null 时不渲染。
     */
    @Test
    void shouldRenderVersionIncrementFilterInDatasetSubquery() {
        DatasetRefReqVO dataset = new DatasetRefReqVO();
        dataset.setDatasetId(1L);
        dataset.setVersionId(2L);
        dataset.setOnlyVersionIncrement(true);
        dataset.setVersionReleaseTime("2026-11-08 10:00:00");

        TagSearchQuery query = taggingQueryBuilder.convertForUnified(
                null, List.of(new RowDomainGroup(TargetIdPredicate.IS_NULL,
                        singleGroup(eq("tag_ego_weather", "晴天")))),
                null, DirectionEnum.NEXT, true, 50, 0, DT_RANGE, dataset);

        assertTrue(query.tagWhereClause().contains(" AND version_id = #{query.versionId}"
                + " AND item_type = 'CLIP'"
                + " AND create_time > CAST(#{query.versionReleaseTime} AS DATETIME)"), query.tagWhereClause());
        assertEquals(List.of("晴天"), query.tagValues());

        dataset.setOnlyVersionIncrement(false);
        TagSearchQuery full = taggingQueryBuilder.convertForUnified(
                null, List.of(new RowDomainGroup(TargetIdPredicate.IS_NULL,
                        singleGroup(eq("tag_ego_weather", "晴天")))),
                null, DirectionEnum.NEXT, true, 50, 0, DT_RANGE, dataset);
        assertFalse(full.tagWhereClause().contains("create_time"), full.tagWhereClause());
    }

    /**
     * dataset 版本增量过滤（块级片段路径）：XML unifiedFilter 骨架承载 create_time 条件，
     * 分页与 count 同条件；标记为 false 时不渲染。
     */
    @Test
    void shouldRenderVersionIncrementFilterInMapperSkeleton() throws Exception {
        TagSearchQuery incremental = new TagSearchQuery("tag_only",
                "clip_id IN (SELECT clip_id FROM dws.v_tag_result_frame WHERE 1==1)",
                null, null, 20, 0, null, null, null, null,
                "20260101", "20260131", DirectionEnum.NEXT, false, 1L, 2L,
                null, null, true, "2026-11-08 10:00:00", null, null, null, null);
        for (String statement : List.of("tagSearchClipUnified", "tagSearchCountUnified")) {
            BoundSql sql = mapperSql(statement, incremental);
            assertTrue(sql.getSql().contains("AND create_time > CAST(? AS DATETIME)"), sql.getSql());
            assertTrue(sql.getParameterMappings().stream()
                            .anyMatch(p -> "query.versionReleaseTime".equals(p.getProperty())),
                    sql.getParameterMappings().toString());
        }

        TagSearchQuery fullVersion = new TagSearchQuery("tag_only",
                "clip_id IN (SELECT clip_id FROM dws.v_tag_result_frame WHERE 1==1)",
                null, null, 20, 0, null, null, null, null,
                "20260101", "20260131", DirectionEnum.NEXT, false, 1L, 2L,
                null, null, false, "2026-11-08 10:00:00", null, null, null, null);
        for (String statement : List.of("tagSearchClipUnified", "tagSearchCountUnified")) {
            BoundSql sql = mapperSql(statement, fullVersion);
            assertFalse(sql.getSql().contains("create_time"), sql.getSql());
            assertFalse(sql.getParameterMappings().stream()
                    .anyMatch(p -> "query.versionReleaseTime".equals(p.getProperty())), sql.getSql());
        }
    }

    /**
     * dataset 预热状态过滤（块级片段路径）：tagWhereClause 非 SELECT 开头时由 XML unifiedFilter
     * 骨架承载 dataset 子查询与预热条件，分页与 count 同条件。
     */
    @Test
    void shouldRenderPreheatStatusFiltersInMapperSkeleton() throws Exception {
        GtPreheatStatusConditionReqVO gtOcc = new GtPreheatStatusConditionReqVO();
        gtOcc.setLabelType("occ");
        gtOcc.setStatuses(List.of("RUNNING"));
        TagSearchQuery block = new TagSearchQuery("tag_only",
                "clip_id IN (SELECT clip_id FROM dws.v_tag_result_frame WHERE 1==1)",
                null, null, 20, 0, null, null, null, null,
                "20260101", "20260131", DirectionEnum.NEXT, false, 1L, 2L,
                List.of("PENDING", "RUNNING"), List.of(gtOcc), null, null, null, null, null, null);
        for (String statement : List.of("tagSearchClipUnified", "tagSearchCountUnified")) {
            BoundSql sql = mapperSql(statement, block);
            assertTrue(sql.getSql().contains("AND item_type = 'CLIP'"), sql.getSql());
            // foreach 渲染在 IN 与括号间引入换行，拆开断言
            assertTrue(sql.getSql().contains("AND preheat_status IN"), sql.getSql());
            assertTrue(sql.getSql().contains("(?,?)"), sql.getSql());
            assertTrue(sql.getSql().contains(
                    "get_json_string(gt_preheat_status, CONCAT('$.', ?, '.status')) IN"), sql.getSql());
            // foreach 绑定属性带 __frch_<item>_<n> 前缀，按后缀匹配
            assertTrue(sql.getParameterMappings().stream()
                            .anyMatch(p -> p.getProperty() != null && p.getProperty().endsWith(".labelType")),
                    sql.getParameterMappings().toString());
            assertTrue(sql.getParameterMappings().stream()
                            .anyMatch(p -> p.getProperty() != null && p.getProperty().contains("__frch_st_")),
                    sql.getParameterMappings().toString());
        }
    }

    @Test
    void shouldKeepNonFirstExplicitAndEquivalentAfterOrBlock() {
        tagScopeProperties.setCrossDomainOrEnabled(true);
        ConditionGroupReqVO weather = singleGroup(eq("tag_ego_weather", "晴天"));
        ConditionGroupReqVO vehicle = singleGroup(eq("tag_participant_type_vehicle", "小型车"));
        vehicle.setJoiner(ConditionLogicEnum.OR);
        ConditionGroupReqVO mixed = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(withPath(eq("tag_ego_behavior", "X"), "cate_ego.behavior"),
                        withPath(leaf("tag_ego_speed", ConditionOperatorEnum.EQ,
                                ConditionValueTypeEnum.NUMBER, 30), "cate_ego.speed"),
                        eq("tag_participant_cycling", "两轮骑行")), List.of());
        TagSearchQuery implicit = renderThroughNormalization(List.of(weather, vehicle, mixed));
        mixed.setJoiner(ConditionLogicEnum.AND);
        TagSearchQuery explicit = renderThroughNormalization(List.of(weather, vehicle, mixed));

        assertEquals(implicit.tagWhereClause(), explicit.tagWhereClause());
        assertEquals(implicit.tagValues(), explicit.tagValues());
    }

    @Test
    void shouldUseSameNormalizedFiltersForAdapterPageAndDedicatedCount() throws Exception {
        enableIdentityAnchors();
        tagScopeProperties.setCrossDomainOrEnabled(true);
        ConditionGroupReqVO weather = singleGroup(eq("tag_ego_weather", "晴天"));
        ConditionGroupReqVO mixed = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(withPath(eq("tag_ego_behavior", "X"), "cate_ego.behavior"),
                        withPath(leaf("tag_ego_speed", ConditionOperatorEnum.EQ,
                                ConditionValueTypeEnum.NUMBER, 30), "cate_ego.speed"),
                        eq("tag_participant_type_vehicle", "小型车"),
                        eq("tag_participant_position", "位置A")), List.of());
        mixed.setJoiner(ConditionLogicEnum.OR);
        List<ConditionGroupReqVO> raw = List.of(weather, mixed);
        TagSearchQuery expected = renderThroughNormalization(raw);
        DatasetRefReqVO dataset = new DatasetRefReqVO();
        dataset.setDatasetId(1L);
        dataset.setVersionId(2L);

        // 直接调用适配器与经引擎预归一化后调用，均应保留同一簇和 OR 括号。
        for (List<ConditionGroupReqVO> groups : List.of(raw, tagFormRouter.normalizeFrameGrouping(raw))) {
            TagSearchMapper mapper = mock(TagSearchMapper.class);
            when(mapper.tagSearchClipUnified(any())).thenReturn(List.of());
            when(mapper.tagSearchCountUnified(any())).thenReturn(7L);
            TagSearchRepository repository = new TagSearchRepository();
            setField(repository, "tagSearchMapper", mapper);
            setField(taggingQueryBuilder, "tagSearchRepository", repository);
            TaggingSourceAdapter adapter = new TaggingSourceAdapter();
            setField(adapter, "tagTableQueryStrategyResolver",
                    new TagTableQueryStrategyResolver(List.of(taggingQueryBuilder), TagTableModeEnum.FRAME));
            setField(adapter, "tagFormRouter", tagFormRouter);
            setField(adapter, "tagFilterFolder", new TagFilterFolder());
            setField(adapter, "dtRangeResolver", new DtRangeResolver());
            setField(adapter, "queryEngineProperties", new QueryEngineProperties());
            QueryContext context = new QueryContext("test", new TimeRangeReqVO("2026-01-01", "2026-01-31", null),
                    dataset, null, groups, null, new PageReqVO(1, 20), null, "clip-100", DirectionEnum.PREV);

            assertEquals(7L, adapter.queryUnified(context).totalCount());
            ArgumentCaptor<TagSearchQuery> page = ArgumentCaptor.forClass(TagSearchQuery.class);
            ArgumentCaptor<TagSearchQuery> count = ArgumentCaptor.forClass(TagSearchQuery.class);
            verify(mapper).tagSearchClipUnified(page.capture());
            verify(mapper).tagSearchCountUnified(count.capture());
            verifyNoMoreInteractions(mapper);
            for (TagSearchQuery query : List.of(page.getValue(), count.getValue())) {
                assertEquals(expected.tagWhereClause(), query.tagWhereClause());
                assertEquals(expected.tagValues(), query.tagValues());
                assertEquals("20260101", query.dtStart());
                assertEquals("20260131", query.dtEnd());
                assertEquals(1L, query.datasetId());
                assertEquals(2L, query.versionId());
            }
            assertEquals("clip-100", page.getValue().cursor());
            assertNull(count.getValue().cursor());
            assertEquals(0, count.getValue().limit());
        }
    }

    /** 缺标签条件时分页/count 均安全返回空集（dt 占位不参与该判定）。 */
    @Test
    void shouldFailClosedInMapperWhenTagClauseIsMissing() throws Exception {
        TagSearchQuery missingTag = taggingQueryBuilder.convertForUnified(
                List.of(), List.of(), null, null, false, 20, 0, DT_RANGE, null);
        for (String statement : List.of("tagSearchClipUnified", "tagSearchCountUnified")) {
            BoundSql sql = mapperSql(statement, missingTag);
            assertTrue(sql.getSql().contains("1=0"), sql.getSql());
            assertFalse(sql.getSql().contains("1==1"), sql.getSql());
            assertFalse(sql.getParameterMappings().stream()
                    .anyMatch(p -> p.getProperty().startsWith("query.tagValues")));
        }
        // 有标签条件但缺 dt：dt 未下推，查询仍可执行（不降级为空集）
        TagSearchQuery missingDt = new TagSearchQuery("tag_only",
                "extra_tags['tag_participant_type_vehicle'] = #{query.tagValues[0]}",
                List.of("小型车"), null, 20, 0,
                null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null);
        BoundSql sql = mapperSql("tagSearchClipUnified", missingDt);
        assertTrue(sql.getSql().contains("1==1"), sql.getSql());
        assertFalse(sql.getSql().contains("1=0"), sql.getSql());
    }

    /**
     * clipNo 下推：完整 SELECT 路径由 renderClipNoFilter 渲染（长度=60 等值、否则 LIKE），
     * 块级片段路径由 mapper XML unifiedFilter 骨架承载，分页与 count 共用同一条件。
     */
    @Test
    void shouldThreadClipNoIntoUnifiedSelectAndMapperSkeleton() throws Exception {
        // 完整 SELECT 路径（行级单组）：LIKE
        TagSearchQuery fuzzy = taggingQueryBuilder.convertForUnified(
                null, List.of(new RowDomainGroup(TargetIdPredicate.IS_NULL,
                        singleGroup(eq("tag_ego_weather", "晴天")))),
                null, DirectionEnum.NEXT, true, 50, 0, DT_RANGE, null, "E2520", false);
        assertTrue(fuzzy.tagWhereClause().contains(
                " AND clip_id LIKE CONCAT('%', #{query.clipNoFilter}, '%')"), fuzzy.tagWhereClause());
        assertFalse(fuzzy.clipNoExact());

        // 完整 SELECT 路径：长度=60（完整 clip_id）→ 精确等值，不再 LIKE
        String fullClipId = "c".repeat(60);
        TagSearchQuery exact = taggingQueryBuilder.convertForUnified(
                null, List.of(new RowDomainGroup(TargetIdPredicate.IS_NULL,
                        singleGroup(eq("tag_ego_weather", "晴天")))),
                null, DirectionEnum.NEXT, true, 50, 0, DT_RANGE, null, fullClipId, true);
        assertTrue(exact.tagWhereClause().contains(" AND clip_id = #{query.clipNoFilter}"),
                exact.tagWhereClause());
        assertFalse(exact.tagWhereClause().contains("LIKE"), exact.tagWhereClause());

        // 块级片段路径（tagWhereClause 非 SELECT 开头）：XML unifiedFilter 承载 clipNo，分页与 count 同条件
        TagSearchQuery block = new TagSearchQuery("tag_only",
                "clip_id IN (SELECT clip_id FROM dws.v_tag_result_frame WHERE 1==1)",
                null, null, 20, 0, null, null, null, null,
                "20260101", "20260131", DirectionEnum.NEXT, false, null, null, null, null, null, null,
                "E2520", false, null, null);
        for (String statement : List.of("tagSearchClipUnified", "tagSearchCountUnified")) {
            BoundSql blockSql = mapperSql(statement, block);
            // BoundSql.getSql() 已将 #{} 解析为 ?，绑定属性由 parameterMappings 断言
            assertTrue(blockSql.getSql().contains("AND clip_id LIKE CONCAT('%', ?, '%')"), blockSql.getSql());
            assertTrue(blockSql.getParameterMappings().stream()
                            .anyMatch(p -> "query.clipNoFilter".equals(p.getProperty())),
                    blockSql.getParameterMappings().toString());
        }
    }

    /**
     * clipNos 批量下推：完整 SELECT 路径由 renderClipNos 渲染索引绑定 IN（与 resultSources 同款），
     * 块级片段路径由 mapper XML unifiedFilter 骨架承载，分页与 count 共用同一条件。
     */
    @Test
    void shouldThreadClipNosIntoUnifiedSelectAndMapperSkeleton() throws Exception {
        List<String> clipNos = List.of("clip_A", "clip_B");
        // 完整 SELECT 路径（行级单组）：索引绑定 IN
        TagSearchQuery query = taggingQueryBuilder.convertForUnified(
                null, List.of(new RowDomainGroup(TargetIdPredicate.IS_NULL,
                        singleGroup(eq("tag_ego_weather", "晴天")))),
                null, DirectionEnum.NEXT, true, 50, 0, DT_RANGE, null, null, false, clipNos, null);
        assertTrue(query.tagWhereClause().contains(
                " AND clip_id IN (#{query.clipNos[0]}, #{query.clipNos[1]})"), query.tagWhereClause());

        // 块级片段路径：XML unifiedFilter 承载 clipNos，分页与 count 同条件
        TagSearchQuery block = new TagSearchQuery("tag_only",
                "clip_id IN (SELECT clip_id FROM dws.v_tag_result_frame WHERE 1==1)",
                null, null, 20, 0, null, null, null, null,
                "20260101", "20260131", DirectionEnum.NEXT, false, null, null, null, null, null, null,
                null, null, clipNos, null);
        for (String statement : List.of("tagSearchClipUnified", "tagSearchCountUnified")) {
            BoundSql sql = mapperSql(statement, block);
            assertTrue(sql.getSql().contains("AND clip_id IN"), sql.getSql());
            assertTrue(sql.getSql().contains("(?,?)"), sql.getSql());
        }
    }

    @Test
    void shouldRenderUserRequestWithConfiguredIdentityCodesAndAlignedPageCount() throws Exception {
        enableConfiguredIdentityAnchors();
        List<ConditionGroupReqVO> groups = userIdentityFilters();
        for (boolean includeCycling : List.of(false, true)) {
            if (includeCycling) {
                List<ConditionReqVO> conditions = new ArrayList<>(groups.get(0).getConditions());
                conditions.add(withPath(eq("tag_participant_type_cycling", "两轮骑行"),
                        "cate_participant.cate_participant_type.tag_participant_type_cycling"));
                conditions.add(withPath(eq("tag_participant_attr_position", "左"),
                        "cate_participant.cate_participant_attr.tag_participant_attr_position"));
                groups.get(0).setConditions(conditions);
            }
            String v0 = "extra_tags['tag_participant_type_vehicle'] = #{query.tagValues[0]}";
            String speed1 = "CAST(frame_tags['tag_participant_attr_speed'] AS DOUBLE) > #{query.tagValues[1]}";
            String pos2 = "extra_tags['tag_participant_attr_position'] = #{query.tagValues[2]}";
            String v3 = "extra_tags['tag_participant_type_vehicle'] = #{query.tagValues[3]}";
            String speed4 = "CAST(frame_tags['tag_participant_attr_speed'] AS DOUBLE) > #{query.tagValues[4]}";
            String cyc5 = "extra_tags['tag_participant_type_cycling'] = #{query.tagValues[5]}";
            String pos6 = "extra_tags['tag_participant_attr_position'] = #{query.tagValues[6]}";
            String whereOr = "(target_id IS NOT NULL AND ((" + v0 + " AND " + speed1 + " AND " + pos2
                    + ") OR (" + v3 + " AND " + speed4 + ")"
                    + (includeCycling ? " OR (" + cyc5 + " AND " + pos6 + ")" : "") + "))";
            String having = "(SUM(CASE WHEN target_id IS NOT NULL AND (" + v0 + " AND " + speed1 + " AND " + pos2
                    + ") THEN 1 ELSE 0 END) > 0 AND SUM(CASE WHEN target_id IS NOT NULL AND (" + v3 + " AND " + speed4
                    + ") THEN 1 ELSE 0 END) > 0"
                    + (includeCycling ? " AND SUM(CASE WHEN target_id IS NOT NULL AND (" + cyc5 + " AND " + pos6
                    + ") THEN 1 ELSE 0 END) > 0" : "") + ")";
            // 多身份簇 → 跨行 AND：scene 外提 + WHERE 单元 OR 预过滤（单元=簇内 AND 链）+ GROUP BY clip_id HAVING 逐簇 SUM>0 AND
            String expected = "SELECT clip_id FROM dws.v_tag_result_frame WHERE 1==1"
                    + " AND scene_tags['tag_environment_weather'] = #{query.tagValues[" + (includeCycling ? 7 : 5) + "]}"
                    + " AND (" + whereOr + ") GROUP BY clip_id HAVING " + having;
            TagSearchQuery query = renderThroughNormalization(groups);
            assertEquals(expected, query.tagWhereClause());
            assertEquals(includeCycling ? List.of("大型车", 1.0, "前", "小型车", 2.0, "两轮骑行", "左", "晴天")
                    : List.of("大型车", 1.0, "前", "小型车", 2.0, "晴天"), query.tagValues());
            for (String statement : List.of("tagSearchClipUnified", "tagSearchCountUnified")) {
                BoundSql sql = mapperSql(statement, query);
                assertTrue(sql.getSql().contains("GROUP BY clip_id HAVING"), sql.getSql());
                // WHERE 行级单元 OR 预过滤：单元=簇内 AND 链（单元内无 OR），n 个单元 n-1 个单元间 OR
                assertEquals(includeCycling ? 2 : 1, countOccurrences(sql.getSql(), " OR "), sql.getSql());
                // 值只绑定一次：预过滤与 HAVING 复用同一占位符，去重后占位符数等于 tagValues 数
                assertEquals(query.tagValues().size(), sql.getParameterMappings().stream()
                        .map(p -> p.getProperty()).filter(p -> p.startsWith("query.tagValues["))
                        .distinct().count());
            }
        }
    }

    @Test
    void shouldBindFrameAttributesByIdentityWithoutDependingOnPathOrCategory() throws Exception {
        enableConfiguredIdentityAnchors();
        List<ConditionGroupReqVO> groups = userIdentityFilters();
        TagSearchQuery expected = renderThroughNormalization(groups);
        for (ConditionReqVO condition : groups.get(0).getConditions()) {
            condition.setTagPath(null);
            condition.setCategoryCode(null);
        }
        groups.get(0).setLogic(null);
        List<ConditionGroupReqVO> normalized = tagFormRouter.normalizeFrameGrouping(groups);
        assertEquals(normalized, tagFormRouter.normalizeFrameGrouping(normalized), "重复归一化不得改变分组");
        TagSearchQuery actual = renderThroughNormalization(normalized);
        assertEquals(expected.tagWhereClause(), actual.tagWhereClause());
        assertEquals(expected.tagValues(), actual.tagValues());
    }

    @Test
    void shouldOnlyStartGroupsForExactConfiguredIdentityCodes() {
        tagScopeProperties.setIdentityTagCodes(List.of("tag_participant_type_vehicle", "tag_participant_type"));
        ConditionGroupReqVO group = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(eq("tag_participant_type_vehicle", "大型车"),
                        eq("tag_participant_type_cycling", "两轮骑行"),
                        eq("tag_participant_attr_position", "前")), List.of());
        TagSearchQuery query = renderThroughNormalization(List.of(group));
        assertEquals(rowSelect("(target_id IS NOT NULL AND (extra_tags['tag_participant_type_vehicle'] = #{query.tagValues[0]}"
                + " AND extra_tags['tag_participant_type_cycling'] = #{query.tagValues[1]}"
                + " AND extra_tags['tag_participant_attr_position'] = #{query.tagValues[2]}))"), query.tagWhereClause());
    }

    @Test
    void shouldKeepOrphanConstraintAsSeparateClipAssertion() {
        enableIdentityAnchors();
        ConditionGroupReqVO group = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(eq("tag_participant_position", "前"), eq("tag_participant_type_vehicle", "大型车"),
                        eq("tag_participant_posture", "行驶"), eq("tag_participant_cycling", "两轮骑行")), List.of());
        String clause = renderThroughNormalization(List.of(group)).tagWhereClause();
        // 首锚之前的无主属性（position）独立成单元，与两身份簇（vehicle+posture / cycling）全部跨行 AND
        assertTrue(clause.contains("GROUP BY clip_id HAVING (SUM(CASE WHEN target_id IS NOT NULL AND ("
                + "extra_tags['tag_participant_type_vehicle'] = #{query.tagValues[1]}"
                + " AND extra_tags['tag_participant_posture'] = #{query.tagValues[2]}) THEN 1 ELSE 0 END) > 0"
                + " AND SUM(CASE WHEN target_id IS NOT NULL AND (extra_tags['tag_participant_cycling']"
                + " = #{query.tagValues[3]}) THEN 1 ELSE 0 END) > 0 AND SUM(CASE WHEN target_id IS NOT NULL AND ("
                + "extra_tags['tag_participant_position'] = #{query.tagValues[0]}) THEN 1 ELSE 0 END) > 0)"), clause);
    }

    private void enableConfiguredIdentityAnchors() throws Exception {
        try (InputStream input = getClass().getClassLoader().getResourceAsStream("application.yml")) {
            assertNotNull(input);
            Map<?, ?> root = new Yaml().load(input);
            Map<?, ?> dataclip = (Map<?, ?>) root.get("dataclip");
            Map<?, ?> query = (Map<?, ?>) dataclip.get("query");
            Map<?, ?> tagScope = (Map<?, ?>) query.get("tag-scope");
            List<?> codes = (List<?>) tagScope.get("identity-tag-codes");
            tagScopeProperties.setIdentityTagCodes(codes.stream().map(String.class::cast).toList());
        }
    }

    private List<ConditionGroupReqVO> userIdentityFilters() throws Exception {
        return new ObjectMapper().readValue("""
                [{"logic":"AND","conditions":[
                  {"categoryCode":"cate_participant_type","tagPath":"cate_participant.cate_participant_type.tag_participant_type_vehicle","field":"tag_participant_type_vehicle","operator":"EQ","value":"大型车","valueType":"STRING"},
                  {"categoryCode":"cate_participant_attr","tagPath":"cate_participant.cate_participant_attr.tag_participant_attr_speed","field":"tag_participant_attr_speed","operator":"GT","value":1,"valueType":"NUMBER"},
                  {"categoryCode":"cate_participant_attr","tagPath":"cate_participant.cate_participant_attr.tag_participant_attr_position","field":"tag_participant_attr_position","operator":"EQ","value":"前","valueType":"STRING"},
                  {"categoryCode":"cate_participant_type","tagPath":"cate_participant.cate_participant_type.tag_participant_type_vehicle","field":"tag_participant_type_vehicle","operator":"EQ","value":"小型车","valueType":"STRING"},
                  {"categoryCode":"cate_participant_attr","tagPath":"cate_participant.cate_participant_attr.tag_participant_attr_speed","field":"tag_participant_attr_speed","operator":"GT","value":2,"valueType":"NUMBER"}
                ],"children":[]},{"logic":"AND","joiner":"AND","conditions":[
                  {"categoryCode":"cate_environment_natural","tagPath":"cate_environment.cate_environment_natural.tag_environment_weather","field":"tag_environment_weather","operator":"EQ","value":"晴天","valueType":"STRING"}
                ],"children":[]}]
                """, new TypeReference<>() {});
    }

    private void enableIdentityAnchors() {
        tagScopeProperties.setIdentityTagCodes(List.of("tag_participant_type_vehicle", "tag_participant_cycling"));
    }

    private TagSearchQuery renderThroughNormalization(List<ConditionGroupReqVO> groups) {
        TagFilterFolder folder = new TagFilterFolder();
        assertNull(folder.validateProtocol(groups));
        List<ConditionGroupReqVO> normalized = tagFormRouter.normalizeFrameGrouping(groups);
        assertNull(folder.validateProtocol(normalized));
        List<ConditionGroupReqVO> folded = folder.fold(normalized);
        assertNull(tagFormRouter.validateCrossDomainOr(folded));
        return taggingQueryBuilder.convertForUnified(folded, tagFormRouter.splitByRowDomain(folded),
                null, DirectionEnum.NEXT, false, 20, 0, DT_RANGE, null);
    }

    private static ConditionReqVO withPath(ConditionReqVO condition, String path) {
        condition.setTagPath(path);
        return condition;
    }

    private static BoundSql mapperSql(String statement, TagSearchQuery query) throws Exception {
        Configuration configuration = new Configuration();
        Properties variables = new Properties();
        variables.setProperty("dbs.dws", "dws");
        configuration.setVariables(variables);
        String resource = "mapper/selectdb/TagSearchMapper.xml";
        try (InputStream input = TaggingQueryBuilderTest.class.getClassLoader().getResourceAsStream(resource)) {
            assertNotNull(input);
            new XMLMapperBuilder(input, configuration, resource, configuration.getSqlFragments()).parse();
        }
        return configuration.getMappedStatement("com.deepway.adc.datamini.dal.mapper.selectdb.TagSearchMapper."
                + statement).getBoundSql(Map.of("query", query));
    }

    // ==================== 辅助 ====================

    private TagSearchQuery renderUnified(ConditionGroupReqVO group) {
        return taggingQueryBuilder.convertForUnified(
                List.of(new RowDomainGroup(TargetIdPredicate.IS_NULL, group)),
                null, DirectionEnum.NEXT, true, 50, 0, DT_RANGE, null);
    }

    private void assertRangeInner(Object value, String expectedInner) {
        TagSearchQuery query = renderUnified(singleGroup(between("tag_ego_speed", value)));
        assertEquals(rowSelect(egoRowWrap(expectedInner)), query.tagWhereClause());
        assertEquals(List.of(1.0, 10.0), query.tagValues());
    }

    private static String egoRowWrap(String inner) {
        return "(target_id IS NULL AND (" + inner + "))";
    }

    /** 行级单组统一宽表完整 SELECT：SELECT DISTINCT clip_id FROM 宽表 WHERE 1==1 AND (whereExpr) */
    private static String rowSelect(String whereExpr) {
        return "SELECT DISTINCT clip_id FROM dws.v_tag_result_frame WHERE 1==1 AND (" + whereExpr + ")";
    }

    /**
     * clip 级跨行求交统一宽表完整 SELECT：SELECT clip_id FROM 宽表 WHERE 1==1 AND (whereOr)
     * GROUP BY clip_id HAVING having（whereOr 为行级 OR 预过滤组员，having 为括号包裹的断言树）
     */
    private static String clipSelect(String whereOr, String having) {
        return "SELECT clip_id FROM dws.v_tag_result_frame WHERE 1==1 AND (" + whereOr
                + ") GROUP BY clip_id HAVING " + having;
    }

    private static ConditionReqVO between(String field, Object value) {
        return leaf(field, ConditionOperatorEnum.BETWEEN, ConditionValueTypeEnum.NUMBER, value);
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

    private static ConditionGroupReqVO singleGroup(ConditionReqVO cond) {
        return ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(cond), List.of());
    }

    private static Map<String, Object> boundary(Object min, Object max) {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("min", min);
        map.put("max", max);
        return map;
    }

    private static Map<String, Object> withFlag(Map<String, Object> map, String key, Object flag) {
        map.put(key, flag);
        return map;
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

    /** FRAME 策略未覆盖帧范围执行：基类默认返回空，不触碰任何数据源 */
    @Test
    void shouldReturnEmptyFrameRangeRowsWithoutImplementation() {
        assertTrue(taggingQueryBuilder.queryFrameRanges(new TagFrameRangeQuery()).isEmpty());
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
     * 范围注册表桩：直接返回预置 map，绕过 ensureFresh 的 TTL 刷新与仓库依赖
     */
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

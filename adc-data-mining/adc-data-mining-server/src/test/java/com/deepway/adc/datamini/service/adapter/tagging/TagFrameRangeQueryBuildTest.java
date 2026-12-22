package com.deepway.adc.datamini.service.adapter.tagging;

import com.deepway.adc.datamini.config.SelectDbSchemaProperties;
import com.deepway.adc.datamini.controller.vo.clip.ConditionGroupReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ConditionReqVO;
import com.deepway.adc.datamini.enums.ConditionLogicEnum;
import com.deepway.adc.datamini.enums.ConditionOperatorEnum;
import com.deepway.adc.datamini.enums.ConditionValueTypeEnum;
import com.deepway.adc.datamini.repository.query.tag.TagFrameRangeQuery;
import com.deepway.adc.datamini.service.adapter.tagging.DtRangeResolver.DtRange;
import com.deepway.adc.datamini.service.dto.query.TagScope;
import org.apache.ibatis.builder.xml.XMLMapperBuilder;
import org.apache.ibatis.mapping.BoundSql;
import org.apache.ibatis.mapping.ParameterMapping;
import org.apache.ibatis.session.Configuration;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.io.InputStream;
import java.lang.reflect.Field;
import java.util.List;
import java.util.Map;
import java.util.Properties;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * COMBINE 命中首尾帧聚合 SQL 构建：每单元独立 MIN/MAX(CASE WHEN …) 聚合列、
 * TARGET 簇谓词括号原子性且不带 target_id 行域谓词、值全部参数绑定、
 * XML 骨架按 clip_id + target_id 聚合、空 clipNos fail-closed。
 */
class TagFrameRangeQueryBuildTest {

    private static final DtRange DT_RANGE = new DtRange("20260101", "20260131");

    private CombineTagQueryBuilder builder;

    @BeforeEach
    void setUp() throws Exception {
        builder = new CombineTagQueryBuilder();
        SelectDbSchemaProperties schemaProperties = new SelectDbSchemaProperties();
        schemaProperties.setDws("dws");
        setField(builder, "selectDbSchemaProperties", schemaProperties);
        builder.initTableNames();
    }

    @Test
    void shouldRenderPerUnitMinMaxCaseColumns() {
        TagFrameRangeUnit weather = egoUnit(1, eq("tag_ego_weather", "晴天"));
        ConditionGroupReqVO orGroup = ConditionGroupReqVO.of(ConditionLogicEnum.OR,
                List.of(eq("tag_ego_role_convoy", "编队后车"), eq("tag_ego_role_convoy", "头车")), List.of());
        TagFrameRangeUnit convoy = new TagFrameRangeUnit(2, TagScope.EGO, orGroup,
                orGroup.getConditions());

        TagFrameRangeQuery query = builder.buildFrameRangeQuery(
                List.of(weather, convoy), List.of("clip-1"), DT_RANGE);

        String weatherExpr = "ARRAY_CONTAINS(CAST(tags['tag_ego_weather'] AS ARRAY<STRING>), #{query.tagValues[0]})";
        // CASE WHEN 条件以 THEN 为界，OR 无需外层括号；preFilter 侧整体已在 XML 的 AND (…) 内
        String convoyExpr = "ARRAY_CONTAINS(CAST(tags['tag_ego_role_convoy'] AS ARRAY<STRING>), #{query.tagValues[1]})"
                + " OR ARRAY_CONTAINS(CAST(tags['tag_ego_role_convoy'] AS ARRAY<STRING>), #{query.tagValues[2]})";
        assertEquals("clip_id, target_id, result_source, "
                + "MIN(CASE WHEN " + weatherExpr + " THEN frame_ts END) AS u1_first, "
                + "MAX(CASE WHEN " + weatherExpr + " THEN frame_ts END) AS u1_last, "
                + "MIN(CASE WHEN " + convoyExpr + " THEN frame_ts END) AS u2_first, "
                + "MAX(CASE WHEN " + convoyExpr + " THEN frame_ts END) AS u2_last", query.getSelectColumns());
        assertEquals(weatherExpr + " OR " + convoyExpr, query.getPreFilter());
        assertEquals(List.of("晴天", "编队后车", "头车"), query.getTagValues());
        assertEquals("2026-01-01", query.getDtStart(), "clip_start_date 为 DATE 列，绑定值转 ISO");
        assertEquals("2026-01-31", query.getDtEnd());
    }

    @Test
    void shouldRenderTargetClusterWithoutRowDomainPredicate() {
        ConditionGroupReqVO cluster = ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(
                eq("tag_participant_type_vehicle", "小型车"),
                leaf("tag_target_speed", ConditionOperatorEnum.GTE, ConditionValueTypeEnum.INT, "30")), List.of());
        TagFrameRangeUnit unit = new TagFrameRangeUnit(1, TagScope.TARGET, cluster, cluster.getConditions());

        TagFrameRangeQuery query = builder.buildFrameRangeQuery(List.of(unit), List.of("clip-1"), DT_RANGE);

        String expected = "("
                + "ARRAY_CONTAINS(CAST(tags['tag_participant_type_vehicle'] AS ARRAY<STRING>), #{query.tagValues[0]})"
                + " AND ARRAY_SIZE(ARRAY_FILTER(x -> x >= #{query.tagValues[1]},"
                + " CAST(tags['tag_target_speed'] AS ARRAY<DOUBLE>))) > 0)";
        assertTrue(query.getPreFilter().contains(expected), query.getPreFilter());
        assertTrue(query.getSelectColumns().contains("MIN(CASE WHEN " + expected + " THEN frame_ts END) AS u1_first"),
                query.getSelectColumns());
        assertFalse(query.getSelectColumns().contains("target_id IS"),
                "行域谓词（IS NULL/IS NOT NULL）不进 SQL，同一目标物分行由 GROUP BY clip_id, target_id 承担");
        assertFalse(query.getPreFilter().contains("target_id IS"), query.getPreFilter());
    }

    @Test
    void shouldReturnNullWhenNoUnitRenderable() {
        TagFrameRangeUnit invalidField = egoUnit(1, eq("bad field!", "x"));
        assertNull(builder.buildFrameRangeQuery(List.of(invalidField), List.of("clip-1"), DT_RANGE));

        TagFrameRangeUnit stringCompare = egoUnit(1,
                leaf("tag_ego_weather", ConditionOperatorEnum.GT, ConditionValueTypeEnum.STRING, "x"));
        assertNull(builder.buildFrameRangeQuery(List.of(stringCompare), List.of("clip-1"), DT_RANGE));
    }

    @Test
    void shouldRequireTimeRange() {
        assertThrows(IllegalStateException.class, () -> builder.buildFrameRangeQuery(
                List.of(egoUnit(1, eq("tag_ego_weather", "晴天"))), List.of("clip-1"), null));
    }

    @Test
    void shouldBindClipNosAndGroupByClipAndTargetInMapper() throws Exception {
        TagFrameRangeQuery query = builder.buildFrameRangeQuery(
                List.of(egoUnit(1, eq("tag_ego_weather", "晴天"))), List.of("clip-1", "clip-2"), DT_RANGE);

        BoundSql sql = mapperSql("tagFrameRangeCombine", query);
        assertTrue(sql.getSql().contains("FROM dws.v_tag_result_retrieval"), sql.getSql());
        assertTrue(sql.getSql().contains("GROUP BY clip_id, target_id, result_source"), sql.getSql());
        assertTrue(sql.getSql().contains("clip_start_date BETWEEN"), sql.getSql());
        List<String> properties = sql.getParameterMappings().stream()
                .map(ParameterMapping::getProperty).toList();
        assertTrue(properties.contains("query.dtStart"), properties.toString());
        assertTrue(properties.contains("query.dtEnd"), properties.toString());
        assertTrue(properties.contains("query.tagValues[0]"), properties.toString());
        assertTrue(properties.contains("__frch_clipNo_0"), properties.toString());
        assertTrue(properties.contains("__frch_clipNo_1"), properties.toString());
    }

    @Test
    void shouldFailClosedOnEmptyClipNos() throws Exception {
        TagFrameRangeQuery query = builder.buildFrameRangeQuery(
                List.of(egoUnit(1, eq("tag_ego_weather", "晴天"))), List.of(), DT_RANGE);

        BoundSql sql = mapperSql("tagFrameRangeCombine", query);
        assertTrue(sql.getSql().contains("WHERE 1=0"), sql.getSql());
    }

    private TagFrameRangeUnit egoUnit(int unitNo, ConditionReqVO cond) {
        return new TagFrameRangeUnit(unitNo, TagScope.EGO,
                ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(cond), List.of()), List.of(cond));
    }

    private static BoundSql mapperSql(String statement, TagFrameRangeQuery query) throws Exception {
        Configuration configuration = new Configuration();
        Properties variables = new Properties();
        variables.setProperty("dbs.dws", "dws");
        configuration.setVariables(variables);
        String resource = "mapper/selectdb/TagSearchMapper.xml";
        try (InputStream input = TagFrameRangeQueryBuildTest.class.getClassLoader().getResourceAsStream(resource)) {
            assertNotNull(input);
            new XMLMapperBuilder(input, configuration, resource, configuration.getSqlFragments()).parse();
        }
        return configuration.getMappedStatement("com.deepway.adc.datamini.dal.mapper.selectdb.TagSearchMapper."
                + statement).getBoundSql(Map.of("query", query));
    }

    private static void assertNotNull(InputStream input) {
        org.junit.jupiter.api.Assertions.assertNotNull(input);
    }

    private ConditionReqVO eq(String field, Object value) {
        return leaf(field, ConditionOperatorEnum.EQ, ConditionValueTypeEnum.STRING, value);
    }

    private ConditionReqVO leaf(String field, ConditionOperatorEnum operator,
                                ConditionValueTypeEnum valueType, Object value) {
        ConditionReqVO cond = new ConditionReqVO();
        cond.setField(field);
        cond.setOperator(operator);
        cond.setValueType(valueType);
        cond.setValue(value);
        return cond;
    }

    private void setField(Object target, String fieldName, Object fieldValue) throws Exception {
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

package com.deepway.adc.datamini.service.adapter.tagging;

import com.deepway.adc.datamini.controller.vo.clip.ConditionGroupReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ConditionReqVO;
import com.deepway.adc.datamini.enums.ConditionLogicEnum;
import com.deepway.adc.datamini.enums.ConditionOperatorEnum;
import com.deepway.adc.datamini.enums.ConditionValueTypeEnum;
import com.deepway.adc.datamini.framework.exception.ConditionValueInvalidException;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * NUMBER 区间归一层单测（A+B 方案，设计 §4.1 / §5 / §8.1）：
 * 边界对象四种开闭组合 / [min,max] 数组别名 / 全量拒绝规则 / 占位符下标不变量 / validateFilter 定位明细。
 */
class ConditionRangeTest {

    // ==================== parse：形态与开闭 ====================

    @Test
    void shouldParseBoundaryObjectWithClosedDefaults() {
        ConditionRange range = ConditionRange.parse(boundary(1, 10));

        assertEquals(1.0, range.getMin());
        assertEquals(10.0, range.getMax());
        assertTrue(range.isMinInclusive());
        assertTrue(range.isMaxInclusive());
    }

    @Test
    void shouldParseFourOpenCloseCombinations() {
        ConditionRange leftClosed = ConditionRange.parse(withFlag(boundary(1, 10), "maxInclusive", false));
        assertTrue(leftClosed.isMinInclusive());
        assertFalse(leftClosed.isMaxInclusive());

        ConditionRange rightClosed = ConditionRange.parse(withFlag(boundary(1, 10), "minInclusive", false));
        assertFalse(rightClosed.isMinInclusive());
        assertTrue(rightClosed.isMaxInclusive());

        ConditionRange open = ConditionRange.parse(
                withFlag(withFlag(boundary(1, 10), "minInclusive", false), "maxInclusive", false));
        assertFalse(open.isMinInclusive());
        assertFalse(open.isMaxInclusive());
    }

    @Test
    void shouldParseLegacyArrayAsClosedRange() {
        ConditionRange range = ConditionRange.parse(List.of(1, 10));

        assertTrue(range.isMinInclusive());
        assertTrue(range.isMaxInclusive());
        assertEquals(1.0, range.getMin());
        assertEquals(10.0, range.getMax());
    }

    @Test
    void shouldAcceptNumericStringsInArrayAlias() {
        ConditionRange range = ConditionRange.parse(List.of("1", "10"));

        assertEquals(1.0, range.getMin());
        assertEquals(10.0, range.getMax());
    }

    @Test
    void shouldAcceptEqualBoundsWhenFullyClosed() {
        ConditionRange range = ConditionRange.parse(boundary(5, 5));

        assertEquals(5.0, range.getMin());
        assertEquals(5.0, range.getMax());
    }

    // ==================== parse：拒绝规则 ====================

    @Test
    void shouldRejectSingleSidedObject() {
        Map<String, Object> minOnly = new LinkedHashMap<>();
        minOnly.put("min", 1);
        assertMessageContains(minOnly, "value.min 与 value.max 必须同时为 JSON number");

        Map<String, Object> maxOnly = new LinkedHashMap<>();
        maxOnly.put("max", 10);
        assertMessageContains(maxOnly, "value.min 与 value.max 必须同时为 JSON number");
    }

    @Test
    void shouldRejectUnknownKeys() {
        assertMessageContains(withFlag(boundary(1, 10), "maxInclusve", false), "value 含未知键 maxInclusve");

        Map<String, Object> misplaced = new LinkedHashMap<>();
        misplaced.put("form", 1);
        assertMessageContains(misplaced, "value 含未知键 form");
    }

    @Test
    void shouldRejectNonBooleanInclusiveFlag() {
        assertMessageContains(withFlag(boundary(1, 10), "maxInclusive", "true"),
                "value.maxInclusive 必须为 JSON boolean");
        assertMessageContains(withFlag(boundary(1, 10), "minInclusive", null),
                "value.minInclusive 必须为 JSON boolean");
    }

    @Test
    void shouldRejectMinGreaterThanMaxWithoutSwapping() {
        assertMessageContains(boundary(10, 1), "value.min(10) 不能大于 value.max(1)");
    }

    @Test
    void shouldRejectEmptyRangeOnEqualBoundsWithOpenFlag() {
        assertMessageContains(withFlag(boundary(5, 5), "maxInclusive", false), "区间恒空");
    }

    @Test
    void shouldRejectNonJsonNumberBoundaryOnObjectPath() {
        assertMessageContains(boundary("1", 10), "value.min 必须为 JSON number（数字串不接受）");
        assertMessageContains(boundary(true, 10), "value.min 必须为 JSON number（数字串不接受）");
    }

    @Test
    void shouldRejectNonFiniteBoundaries() {
        assertMessageContains(boundary(Double.NaN, 10), "value.min 不是有限数值");
        assertMessageContains(boundary(10, Double.POSITIVE_INFINITY), "value.max 不是有限数值");
        assertMessageContains(List.of("1", "1e999"), "value[1] 不是有限数值");
    }

    @Test
    void shouldRejectArrayWithWrongLength() {
        assertMessageContains(List.of(1), "value 数组长度必须为 2");
        assertMessageContains(List.of(1, 5, 10), "value 数组长度必须为 2");
    }

    @Test
    void shouldRejectFlatScalarValue() {
        assertMessageContains("1-10", "value 必须为边界对象");
    }

    // ==================== render：SQL 渲染与占位符 ====================

    @Test
    void shouldRenderClosedRangeAsBetween() {
        List<Object> tagValues = new ArrayList<>();
        String sql = ConditionRange.parse(boundary(1, 10)).render("col", tagValues, 0);

        assertEquals("col BETWEEN #{query.tagValues[0]} AND #{query.tagValues[1]}", sql);
        assertEquals(List.of(1.0, 10.0), tagValues);
    }

    @Test
    void shouldRenderHalfOpenRangesAsParenthesizedCompound() {
        List<Object> tagValues = new ArrayList<>();
        String sql = ConditionRange.parse(withFlag(boundary(1, 10), "maxInclusive", false))
                .render("col", tagValues, 0);
        assertEquals("(col >= #{query.tagValues[0]} AND col < #{query.tagValues[1]})", sql);

        tagValues.clear();
        sql = ConditionRange.parse(withFlag(boundary(1, 10), "minInclusive", false))
                .render("col", tagValues, 0);
        assertEquals("(col > #{query.tagValues[0]} AND col <= #{query.tagValues[1]})", sql);

        tagValues.clear();
        sql = ConditionRange.parse(withFlag(withFlag(boundary(1, 10), "minInclusive", false), "maxInclusive", false))
                .render("col", tagValues, 0);
        assertEquals("(col > #{query.tagValues[0]} AND col < #{query.tagValues[1]})", sql);

        assertEquals(List.of(1.0, 10.0), tagValues);
    }

    @Test
    void shouldAlignPlaceholderIndexWithBase() {
        List<Object> tagValues = new ArrayList<>(List.of("pre"));
        String sql = ConditionRange.parse(boundary(2, 8)).render("col", tagValues, 3);

        assertEquals("col BETWEEN #{query.tagValues[3]} AND #{query.tagValues[4]}", sql);
        assertEquals(List.of("pre", 2.0, 8.0), tagValues);
    }

    // ==================== validateFilter：扫描与定位明细 ====================

    @Test
    void shouldSkipNullAndEmptyFilter() {
        assertNull(ConditionRange.validateFilter(null));
        assertNull(ConditionRange.validateFilter(List.of()));
        assertNull(ConditionRange.validateFilter(List.of(ConditionGroupReqVO.of(
                ConditionLogicEnum.AND, null, null))));
    }

    @Test
    void shouldLocateInvalidBetweenLeafWithFieldPrefix() {
        ConditionGroupReqVO group = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(leaf("tag_ego_speed", ConditionOperatorEnum.BETWEEN, ConditionValueTypeEnum.NUMBER,
                        boundary(10, 1))), List.of());

        String detail = ConditionRange.validateFilter(List.of(group));

        assertEquals("tag_ego_speed 的 value.min(10) 不能大于 value.max(1)", detail);
    }

    @Test
    void shouldSkipStringBetweenLeaf() {
        ConditionGroupReqVO group = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(leaf("tag_name", ConditionOperatorEnum.BETWEEN, ConditionValueTypeEnum.STRING, "1-10")), List.of());

        assertNull(ConditionRange.validateFilter(List.of(group)));
    }

    @Test
    void shouldRejectBoundaryObjectOnComparisonOperators() {
        for (ConditionOperatorEnum operator : List.of(ConditionOperatorEnum.GT, ConditionOperatorEnum.GTE,
                ConditionOperatorEnum.LT, ConditionOperatorEnum.LTE)) {
            ConditionGroupReqVO group = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                    List.of(leaf("tag_ego_speed", operator, ConditionValueTypeEnum.NUMBER, boundary(1, 10))), List.of());

            String detail = ConditionRange.validateFilter(List.of(group));

            assertEquals("tag_ego_speed 的 value 不能为边界对象（比较类算子仅收标量值，双边区间请用 BETWEEN）", detail);
        }
    }

    @Test
    void shouldRejectNonNumericScalarOnComparisonOperator() {
        ConditionGroupReqVO group = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(leaf("tag_ego_speed", ConditionOperatorEnum.GTE, ConditionValueTypeEnum.INT, "abc")), List.of());

        String detail = ConditionRange.validateFilter(List.of(group));

        assertTrue(detail.startsWith("tag_ego_speed 的 value 不是有限数值"), detail);
    }

    @Test
    void shouldAcceptNumericScalarOnComparisonOperator() {
        ConditionGroupReqVO group = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(leaf("tag_ego_speed", ConditionOperatorEnum.GTE, ConditionValueTypeEnum.INT, 1),
                        leaf("tag_ego_speed", ConditionOperatorEnum.LTE, ConditionValueTypeEnum.NUMBER, "10")), List.of());

        assertNull(ConditionRange.validateFilter(List.of(group)));
    }

    @Test
    void shouldIgnoreComparisonOperatorForNonNumericValueType() {
        ConditionGroupReqVO group = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(leaf("tag_name", ConditionOperatorEnum.GTE, ConditionValueTypeEnum.STRING, boundary(1, 10))), List.of());

        assertNull(ConditionRange.validateFilter(List.of(group)));
    }

    @Test
    void shouldWalkNestedChildren() {
        ConditionGroupReqVO child = ConditionGroupReqVO.of(ConditionLogicEnum.OR,
                List.of(leaf("inner_field", ConditionOperatorEnum.BETWEEN, ConditionValueTypeEnum.NUMBER, "1-10")),
                List.of());
        ConditionGroupReqVO root = ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(), List.of(child));

        String detail = ConditionRange.validateFilter(List.of(root));

        assertTrue(detail.startsWith("inner_field 的 value 必须为边界对象"), detail);
    }

    @Test
    void shouldIgnoreOperatorsOutsideRangeContract() {
        ConditionGroupReqVO group = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(leaf("tag_ego_behavior", ConditionOperatorEnum.EQ, ConditionValueTypeEnum.STRING, "A"),
                        leaf("tag_ego_speed", ConditionOperatorEnum.IN, ConditionValueTypeEnum.NUMBER, List.of(1, 5))),
                List.of());

        assertNull(ConditionRange.validateFilter(List.of(group)));
    }

    // ==================== 辅助 ====================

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

    private static ConditionReqVO leaf(String field, ConditionOperatorEnum operator,
                                       ConditionValueTypeEnum valueType, Object value) {
        ConditionReqVO cond = new ConditionReqVO();
        cond.setField(field);
        cond.setOperator(operator);
        cond.setValueType(valueType);
        cond.setValue(value);
        return cond;
    }

    private static void assertMessageContains(Object value, String expectedFragment) {
        ConditionValueInvalidException exception = assertThrows(ConditionValueInvalidException.class,
                () -> ConditionRange.parse(value));
        assertTrue(exception.getMessage().contains(expectedFragment), exception.getMessage());
    }
}

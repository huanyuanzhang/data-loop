package com.deepway.adc.datamini.service.adapter.tagging;

import com.deepway.adc.datamini.config.TagScopeProperties;
import com.deepway.adc.datamini.controller.vo.clip.ConditionGroupReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ConditionReqVO;
import com.deepway.adc.datamini.enums.ConditionLogicEnum;
import com.deepway.adc.datamini.enums.ConditionOperatorEnum;
import com.deepway.adc.datamini.enums.ConditionValueTypeEnum;
import com.deepway.adc.datamini.service.dto.query.TagScope;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.lang.reflect.Field;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 帧范围计算单元提取：EGO 正向叶子独立成单元、身份锚及其跟随属性成 TARGET 簇、
 * OR 整组一个单元、否定不产生单元、unitNo 保序编号、原请求不被修改。
 */
class TagFrameRangeUnitExtractorTest {

    private TagScopeProperties tagScopeProperties;
    private TagFrameRangeUnitExtractor extractor;

    @BeforeEach
    void setUp() throws Exception {
        Map<String, EnumSet<TagScope>> scopeMap = new LinkedHashMap<>();
        scopeMap.put("tag_ego_weather", EnumSet.of(TagScope.EGO));
        scopeMap.put("tag_ego_role_convoy", EnumSet.of(TagScope.EGO));
        scopeMap.put("tag_participant_type_vehicle", EnumSet.of(TagScope.TARGET));
        scopeMap.put("tag_target_speed", EnumSet.of(TagScope.TARGET));
        scopeMap.put("tag_target_distance", EnumSet.of(TagScope.TARGET));
        scopeMap.put("tag_frame_scene", EnumSet.of(TagScope.FRAME));

        tagScopeProperties = new TagScopeProperties();
        tagScopeProperties.setIdentityTagCodes(List.of("tag_participant_type_vehicle"));

        extractor = new TagFrameRangeUnitExtractor();
        setField(extractor, "tagScopeRegistry", new StubTagScopeRegistry(scopeMap));
        setField(extractor, "tagScopeProperties", tagScopeProperties);
    }

    @Test
    void shouldExtractEachPositiveEgoLeafAsIndependentUnit() {
        List<TagFrameRangeUnit> units = extractor.extract(List.of(andGroup(
                eq("tag_ego_weather", "晴天"), eq("tag_ego_role_convoy", "编队后车"))));

        assertEquals(2, units.size());
        assertEquals(1, units.get(0).getUnitNo());
        assertEquals(TagScope.EGO, units.get(0).getScope());
        assertEquals(List.of("tag_ego_weather"), fields(units.get(0)));
        assertEquals(2, units.get(1).getUnitNo());
        assertEquals(TagScope.EGO, units.get(1).getScope());
        assertEquals(List.of("tag_ego_role_convoy"), fields(units.get(1)));
    }

    @Test
    void shouldExtractIdentityClusterAsSingleTargetUnit() {
        List<TagFrameRangeUnit> units = extractor.extract(List.of(andGroup(
                eq("tag_participant_type_vehicle", "小型车"),
                between("tag_target_speed", 10, 30),
                eq("tag_target_distance", "近距离"))));

        assertEquals(1, units.size());
        assertEquals(1, units.get(0).getUnitNo());
        assertEquals(TagScope.TARGET, units.get(0).getScope());
        assertEquals(List.of("tag_participant_type_vehicle", "tag_target_speed", "tag_target_distance"),
                fields(units.get(0)));
        assertEquals(ConditionLogicEnum.AND, units.get(0).getPredicate().getLogic());
    }

    @Test
    void shouldSplitUnitsPerIdentityAnchorAndBreakFollowingOnEgoLeaf() {
        List<TagFrameRangeUnit> units = extractor.extract(List.of(andGroup(
                eq("tag_participant_type_vehicle", "小型车"),
                eq("tag_target_speed", 30),
                eq("tag_ego_weather", "晴天"),
                eq("tag_target_distance", "近距离"))));

        // 锚1+速度成簇 → 晴天 EGO 单元并结束跟随 → 距离无锚归并 TARGET 单元
        assertEquals(3, units.size());
        assertEquals(TagScope.TARGET, units.get(0).getScope());
        assertEquals(List.of("tag_participant_type_vehicle", "tag_target_speed"), fields(units.get(0)));
        assertEquals(TagScope.EGO, units.get(1).getScope());
        assertEquals(List.of("tag_ego_weather"), fields(units.get(1)));
        assertEquals(TagScope.TARGET, units.get(2).getScope());
        assertEquals(List.of("tag_target_distance"), fields(units.get(2)));
    }

    @Test
    void shouldStartNewClusterOnSecondAnchor() {
        List<TagFrameRangeUnit> units = extractor.extract(List.of(andGroup(
                eq("tag_participant_type_vehicle", "小型车"),
                eq("tag_target_speed", 30),
                eq("tag_participant_type_vehicle", "大型车"),
                eq("tag_target_distance", "近距离"))));

        assertEquals(2, units.size());
        assertEquals(List.of("tag_participant_type_vehicle", "tag_target_speed"), fields(units.get(0)));
        assertEquals(List.of("tag_participant_type_vehicle", "tag_target_distance"), fields(units.get(1)));
    }

    @Test
    void shouldMergeAnchorlessTargetLeavesIntoOneUnit() {
        List<TagFrameRangeUnit> units = extractor.extract(List.of(andGroup(
                eq("tag_target_speed", 30), eq("tag_target_distance", "近距离"))));

        assertEquals(1, units.size());
        assertEquals(TagScope.TARGET, units.get(0).getScope());
        assertEquals(List.of("tag_target_speed", "tag_target_distance"), fields(units.get(0)));
    }

    @Test
    void shouldKeepOrGroupAsSingleUnitWithTargetScopeByUnion() {
        ConditionGroupReqVO orGroup = ConditionGroupReqVO.of(ConditionLogicEnum.OR,
                List.of(eq("tag_ego_weather", "晴天"), eq("tag_participant_type_vehicle", "小型车")), List.of());

        List<TagFrameRangeUnit> units = extractor.extract(List.of(orGroup));

        assertEquals(1, units.size());
        assertEquals(TagScope.TARGET, units.get(0).getScope());
        assertEquals(2, units.get(0).getLeafs().size());
        assertSame(orGroup, units.get(0).getPredicate(), "OR 单元保留原组结构");
    }

    @Test
    void shouldSkipNegationLeavesClustersAndOrGroups() {
        // AND 组内独立 NOT_IN：不产生单元，其他叶子不受影响
        List<TagFrameRangeUnit> units = extractor.extract(List.of(andGroup(
                eq("tag_ego_weather", "晴天"),
                leaf("tag_ego_role_convoy", ConditionOperatorEnum.NOT_IN, ConditionValueTypeEnum.STRING, List.of("x")))));
        assertEquals(1, units.size());
        assertEquals(List.of("tag_ego_weather"), fields(units.get(0)));

        // 身份簇内出现否定 → 整簇跳过
        units = extractor.extract(List.of(andGroup(
                eq("tag_participant_type_vehicle", "小型车"),
                leaf("tag_target_speed", ConditionOperatorEnum.NOT_IN, ConditionValueTypeEnum.NUMBER, List.of(30)))));
        assertTrue(units.isEmpty());

        // OR 组含否定 → 整组跳过
        units = extractor.extract(List.of(ConditionGroupReqVO.of(ConditionLogicEnum.OR,
                List.of(eq("tag_ego_weather", "晴天"),
                        leaf("tag_target_speed", ConditionOperatorEnum.NOT_IN, ConditionValueTypeEnum.NUMBER, List.of(30))),
                List.of())));
        assertTrue(units.isEmpty());
    }

    @Test
    void shouldExcludeNotInAllLeavesFromFrameRangeUnits() {
        // AND 组内独立 NOT_IN_ALL：全称否定无单行级帧语义，不产生单元，其他叶子不受影响
        List<TagFrameRangeUnit> units = extractor.extract(List.of(andGroup(
                eq("tag_ego_weather", "晴天"),
                leaf("tag_ego_role_convoy", ConditionOperatorEnum.NOT_IN_ALL, ConditionValueTypeEnum.STRING,
                        List.of("编队后车", "编队前车")))));
        assertEquals(1, units.size());
        assertEquals(List.of("tag_ego_weather"), fields(units.get(0)));

        // 身份簇内出现 NOT_IN_ALL → 整簇跳过
        units = extractor.extract(List.of(andGroup(
                eq("tag_participant_type_vehicle", "小型车"),
                leaf("tag_target_speed", ConditionOperatorEnum.NOT_IN_ALL, ConditionValueTypeEnum.NUMBER,
                        List.of(10, 30)))));
        assertTrue(units.isEmpty());

        // OR 组含 NOT_IN_ALL → 整组跳过
        units = extractor.extract(List.of(ConditionGroupReqVO.of(ConditionLogicEnum.OR,
                List.of(eq("tag_ego_weather", "晴天"),
                        leaf("tag_target_speed", ConditionOperatorEnum.NOT_IN_ALL, ConditionValueTypeEnum.NUMBER,
                                List.of(10, 30))),
                List.of())));
        assertTrue(units.isEmpty());
    }

    @Test
    void shouldNumberUnitsSequentiallyAndNotMutateOriginalTree() {
        ConditionReqVO weather = eq("tag_ego_weather", "晴天");
        ConditionReqVO vehicle = eq("tag_participant_type_vehicle", "小型车");
        ConditionReqVO speed = eq("tag_target_speed", 30);
        ConditionGroupReqVO group = ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(weather, vehicle, speed), List.of());

        List<TagFrameRangeUnit> units = extractor.extract(List.of(group));

        assertEquals(2, units.size());
        assertEquals(1, units.get(0).getUnitNo());
        assertEquals(2, units.get(1).getUnitNo());
        // 原条件树未被修改：组仍为 3 个原叶子（同一实例），无新增合成结构
        assertEquals(3, group.getConditions().size());
        assertSame(weather, group.getConditions().get(0));
        assertSame(vehicle, group.getConditions().get(1));
        assertSame(speed, group.getConditions().get(2));
        assertTrue(group.getChildren().isEmpty());
    }

    @Test
    void shouldCapUnitsAtLimit() throws Exception {
        TagFrameRangeUnitExtractor capped = new TagFrameRangeUnitExtractor();
        setField(capped, "tagScopeRegistry", new StubTagScopeRegistry(Map.of()));
        setField(capped, "tagScopeProperties", tagScopeProperties);

        java.util.List<ConditionReqVO> leafs = new java.util.ArrayList<>();
        for (int i = 0; i < TagFrameRangeUnitExtractor.MAX_UNITS + 5; i++) {
            leafs.add(eq("tag_ego_weather", "v" + i));
        }
        List<TagFrameRangeUnit> units = capped.extract(List.of(
                ConditionGroupReqVO.of(ConditionLogicEnum.AND, leafs, List.of())));

        assertEquals(TagFrameRangeUnitExtractor.MAX_UNITS, units.size());
        assertEquals(TagFrameRangeUnitExtractor.MAX_UNITS, units.get(units.size() - 1).getUnitNo());
    }

    @Test
    void shouldExcludeMultiValueInAllLeavesFromFrameRangeUnits() {
        // AND 组内独立多值 IN_ALL：不产生单元（值间 AND 无单行级帧语义），其他叶子不受影响
        List<TagFrameRangeUnit> units = extractor.extract(List.of(andGroup(
                eq("tag_ego_weather", "晴天"),
                leaf("tag_ego_role_convoy", ConditionOperatorEnum.IN_ALL, ConditionValueTypeEnum.STRING,
                        List.of("编队后车", "编队前车")))));
        assertEquals(1, units.size());
        assertEquals(List.of("tag_ego_weather"), fields(units.get(0)));

        // 单值 IN_ALL 语义等价 CONTAINS，正常透传（可计算行级帧证据）
        units = extractor.extract(List.of(andGroup(leaf("tag_ego_role_convoy", ConditionOperatorEnum.IN_ALL,
                ConditionValueTypeEnum.STRING, List.of("编队后车")))));
        assertEquals(1, units.size());
        assertEquals(List.of("tag_ego_role_convoy"), fields(units.get(0)));
    }

    @Test
    void shouldSkipIdentityClusterAndOrGroupContainingMultiValueInAll() {
        // 身份簇内出现多值 IN_ALL → 整簇跳过（同行链无法承载跨行存在性）
        List<TagFrameRangeUnit> units = extractor.extract(List.of(andGroup(
                eq("tag_participant_type_vehicle", "小型车"),
                leaf("tag_target_speed", ConditionOperatorEnum.IN_ALL, ConditionValueTypeEnum.NUMBER,
                        List.of(10, 30)))));
        assertTrue(units.isEmpty());

        // OR 组含多值 IN_ALL → 整组跳过（组谓词渲染为值间 OR 会产出错误首尾帧证据）
        units = extractor.extract(List.of(ConditionGroupReqVO.of(ConditionLogicEnum.OR,
                List.of(eq("tag_ego_weather", "晴天"),
                        leaf("tag_target_speed", ConditionOperatorEnum.IN_ALL, ConditionValueTypeEnum.NUMBER,
                                List.of(10, 30))),
                List.of())));
        assertTrue(units.isEmpty());
    }

    private List<String> fields(TagFrameRangeUnit unit) {
        return unit.getLeafs().stream().map(ConditionReqVO::getField).toList();
    }

    private ConditionGroupReqVO andGroup(ConditionReqVO... conditions) {
        return ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(conditions), List.of());
    }

    private ConditionReqVO eq(String field, Object value) {
        return leaf(field, ConditionOperatorEnum.EQ, ConditionValueTypeEnum.STRING, value);
    }

    private ConditionReqVO between(String field, Object min, Object max) {
        return leaf(field, ConditionOperatorEnum.BETWEEN, ConditionValueTypeEnum.NUMBER, List.of(min, max));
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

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
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 跨行域 OR 行域一致性校验与行级渲染判定回归（tag-filter-or-combine-design.md §4.3 / §5.2 / §5.7）：
 * 同行域通过 / 跨行域拒绝（Phase 1 开关关闭）、放开后结构上限守卫（§5.7）、
 * 未知范围保守召回、{@code isRowLevelRenderable} 分区判定、
 * normalizeFrameGrouping 拆分时 joiner 感知包装（§4.2）。
 */
class TagFormRouterTest {

    private TagFormRouter tagFormRouter;
    private TagScopeProperties tagScopeProperties;

    @BeforeEach
    void setUp() throws Exception {
        Map<String, EnumSet<TagScope>> scopeMap = new LinkedHashMap<>();
        scopeMap.put("tag_ego_weather", EnumSet.of(TagScope.EGO));
        scopeMap.put("tag_participant_vehicle", EnumSet.of(TagScope.TARGET));
        scopeMap.put("tag_participant_cycling", EnumSet.of(TagScope.TARGET));
        scopeMap.put("tag_unknown", EnumSet.noneOf(TagScope.class));

        tagScopeProperties = new TagScopeProperties();
        tagFormRouter = new TagFormRouter();
        setField(tagFormRouter, "tagScopeRegistry", new StubTagScopeRegistry(scopeMap));
        setField(tagFormRouter, "tagScopeProperties", tagScopeProperties);
    }

    // ==================== 跨行域 OR 校验（§4.3 / §5.7） ====================

    @Test
    void validateCrossDomainOr_sameDomainOrBlockPasses() {
        // OR 块内全为参与者行（TARGET）→ 同行域，整组下发即可正确表达（存在量词对析取可分配）
        ConditionGroupReqVO orGroup = ConditionGroupReqVO.of(ConditionLogicEnum.OR,
                List.of(leaf("tag_participant_vehicle"), leaf("tag_participant_cycling")), List.of());

        assertNull(tagFormRouter.validateCrossDomainOr(List.of(orGroup)));
    }

    @Test
    void validateCrossDomainOr_crossDomainOrRejectedWhenSwitchOff() {
        // Phase 1（cross-domain-or-enabled=false）：OR 块内 EGO + TARGET 分属两行域 → 20007 拒绝
        ConditionGroupReqVO orGroup = ConditionGroupReqVO.of(ConditionLogicEnum.OR,
                List.of(leaf("tag_ego_weather"), leaf("tag_participant_vehicle")), List.of());

        String reject = tagFormRouter.validateCrossDomainOr(List.of(orGroup));

        assertTrue(reject != null && reject.startsWith("20007:"), reject);
        assertTrue(reject.contains("自车行") && reject.contains("参与者行"), reject);
    }

    @Test
    void validateCrossDomainOr_rejectsJoinedCompositeWithCrossDomainOr() {
        // 折叠产物形态：OR 复合组 conditions 为空、children 承载成员（EGO 组 + TARGET 组）
        ConditionGroupReqVO composite = ConditionGroupReqVO.of(ConditionLogicEnum.OR, List.of(),
                List.of(singleGroup("tag_ego_weather"), singleGroup("tag_participant_vehicle")));

        String reject = tagFormRouter.validateCrossDomainOr(List.of(composite));

        assertTrue(reject != null && reject.startsWith("20007:"), reject);
    }

    @Test
    void validateCrossDomainOr_unknownScopeConservativeRecall() {
        // 未知范围叶子行域不明 → 不触发拒绝（所在块谓词 NONE，保守召回宁多勿漏，§5.7）
        ConditionGroupReqVO orGroup = ConditionGroupReqVO.of(ConditionLogicEnum.OR,
                List.of(leaf("tag_unknown"), leaf("tag_participant_vehicle")), List.of());

        assertNull(tagFormRouter.validateCrossDomainOr(List.of(orGroup)));
    }

    @Test
    void validateCrossDomainOr_releasedWhenSwitchOnAndStructureCompliant() {
        // Phase 2（cross-domain-or-enabled=true）：跨行域 OR 放开为 UNION 编译，结构合规 → 通过
        tagScopeProperties.setCrossDomainOrEnabled(true);
        ConditionGroupReqVO orGroup = ConditionGroupReqVO.of(ConditionLogicEnum.OR,
                List.of(leaf("tag_ego_weather"), leaf("tag_participant_vehicle")), List.of());

        assertNull(tagFormRouter.validateCrossDomainOr(List.of(orGroup)));
    }

    @Test
    void validateCrossDomainOr_rejectsOversizedOrBranchesWhenSwitchOn() {
        // §5.7 结构上限：跨行域 OR 块分支数 > 8 → 拒绝（防 UNION 分支爆炸）
        tagScopeProperties.setCrossDomainOrEnabled(true);
        List<ConditionReqVO> leaves = new ArrayList<>();
        leaves.add(leaf("tag_ego_weather"));
        leaves.add(leaf("tag_participant_vehicle"));
        leaves.add(leaf("tag_participant_cycling"));
        leaves.add(leaf("tag_participant_vehicle"));
        leaves.add(leaf("tag_participant_cycling"));
        leaves.add(leaf("tag_participant_vehicle"));
        leaves.add(leaf("tag_participant_cycling"));
        leaves.add(leaf("tag_participant_vehicle"));
        leaves.add(leaf("tag_participant_cycling"));
        ConditionGroupReqVO orGroup = ConditionGroupReqVO.of(ConditionLogicEnum.OR, leaves, List.of());

        String reject = tagFormRouter.validateCrossDomainOr(List.of(orGroup));

        assertTrue(reject != null && reject.startsWith("20007:"), reject);
        assertTrue(reject.contains("分支数"), reject);
    }

    @Test
    void validateCrossDomainOr_noOrBlockPassesWhenSwitchOn() {
        // 无跨行域 OR 块（纯 AND 树）→ 开关开启也不做结构检查（存量形态零扰动）
        tagScopeProperties.setCrossDomainOrEnabled(true);
        ConditionGroupReqVO deepAnd = ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(),
                List.of(ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(),
                        List.of(ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(),
                                List.of(singleGroup("tag_participant_vehicle")))))));

        assertNull(tagFormRouter.validateCrossDomainOr(List.of(deepAnd)));
    }

    // ==================== 行级可渲染判定（§5.2 因子分区依据） ====================

    @Test
    void isRowLevelRenderable_sameDomainOrTrue_crossDomainOrFalse() {
        ConditionGroupReqVO sameDomain = ConditionGroupReqVO.of(ConditionLogicEnum.OR,
                List.of(leaf("tag_participant_vehicle"), leaf("tag_participant_cycling")), List.of());
        ConditionGroupReqVO crossDomain = ConditionGroupReqVO.of(ConditionLogicEnum.OR,
                List.of(leaf("tag_ego_weather"), leaf("tag_participant_vehicle")), List.of());

        assertTrue(tagFormRouter.isRowLevelRenderable(sameDomain));
        assertFalse(tagFormRouter.isRowLevelRenderable(crossDomain));
    }

    @Test
    void isRowLevelRenderable_andWithCrossDomainOrChildFalse() {
        ConditionGroupReqVO andGroup = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(leaf("tag_participant_vehicle")),
                List.of(ConditionGroupReqVO.of(ConditionLogicEnum.OR,
                        List.of(leaf("tag_ego_weather"), leaf("tag_participant_cycling")), List.of())));

        assertFalse(tagFormRouter.isRowLevelRenderable(andGroup));
    }

    @Test
    void isRowLevelRenderable_plainAndGroupTrue() {
        assertTrue(tagFormRouter.isRowLevelRenderable(singleGroup("tag_ego_weather")));
    }

    // ==================== normalizeFrameGrouping joiner 感知（§4.2） ====================

    @Test
    void normalizeFrameGrouping_noSplitKeepsJoinerGroupAsIs() {
        // 组内条件同行域（全 TARGET）→ 不拆分，原样返回（同一性保证）
        ConditionGroupReqVO group = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(leaf("tag_participant_vehicle"), leaf("tag_participant_cycling")), List.of());
        group.setJoiner(ConditionLogicEnum.OR);
        List<ConditionGroupReqVO> tagFilter = List.of(group);

        // 同一性比较必须对预存入参变量（List.of() 每次调用创建新实例）
        assertSame(tagFilter, tagFormRouter.normalizeFrameGrouping(tagFilter));
    }

    @Test
    void normalizeFrameGrouping_splitWrapsSplitPartsWithOriginalJoiner() {
        // 混合行域的 joiner 组拆分会切断其与前一累积块的 OR 连接 →
        // 拆分部分包装为携带原 joiner 的合成 AND 组，折叠层整体并入前一累积块
        ConditionGroupReqVO group = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(leaf("tag_ego_weather"), leaf("tag_participant_vehicle")), List.of());
        group.setJoiner(ConditionLogicEnum.OR);

        List<ConditionGroupReqVO> normalized = tagFormRouter.normalizeFrameGrouping(List.of(group));

        assertEquals(1, normalized.size());
        ConditionGroupReqVO wrapper = normalized.get(0);
        assertEquals(ConditionLogicEnum.OR, wrapper.getJoiner());
        assertEquals(ConditionLogicEnum.AND, wrapper.getLogic());
        assertEquals(2, wrapper.getChildren().size());
    }

    @Test
    void normalizeFrameGrouping_orGroupWithMixedDomainsKeptIntact() {
        // OR 组不拆：拆分会把组内 OR 改写为组间 AND（语义破坏），整体原样保留
        ConditionGroupReqVO group = ConditionGroupReqVO.of(ConditionLogicEnum.OR,
                List.of(leaf("tag_ego_weather"), leaf("tag_participant_vehicle")), List.of());

        List<ConditionGroupReqVO> normalized = tagFormRouter.normalizeFrameGrouping(List.of(group));

        assertEquals(1, normalized.size());
        assertSame(group, normalized.get(0));
    }

    @Test
    void normalizeFrameGrouping_childrenOnlyJoinerContainerKeptIntact() {
        // A OR (B AND C) 组嵌套表达（D 组 conditions 空、children=簇组、joiner=OR）：
        // 纯 children 容器组免疫归一化（无可处理叶子原样保留），joiner 与簇结构完好穿过，
        // 后续 validateProtocol（嵌套子组无 joiner 合法）与左结合折叠均不受预处理影响
        ConditionGroupReqVO clusterB = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(leaf("tag_participant_vehicle")), List.of());
        ConditionGroupReqVO clusterC = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(leaf("tag_participant_cycling")), List.of());
        ConditionGroupReqVO containerD = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(), List.of(clusterB, clusterC));
        containerD.setJoiner(ConditionLogicEnum.OR);

        List<ConditionGroupReqVO> normalized = tagFormRouter.normalizeFrameGrouping(List.of(containerD));

        assertEquals(1, normalized.size());
        assertSame(containerD, normalized.get(0));
        assertEquals(ConditionLogicEnum.OR, normalized.get(0).getJoiner());
        assertEquals(2, normalized.get(0).getChildren().size());
    }

    @Test
    void normalizeFrameGrouping_joinerContainerWithLeavesKeepsChildrenOnFirstSplitGroup() {
        // 非纯容器（conditions 非空）混行域拆分：children 保留在首个生成组（AND 结合律语义不变），
        // 拆分部分包装为携带原 joiner 的合成 AND 组整体并入前一累积块
        ConditionGroupReqVO clusterB = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(leaf("tag_participant_vehicle")), List.of());
        ConditionGroupReqVO group = ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(leaf("tag_ego_weather"), leaf("tag_participant_cycling")), List.of(clusterB));
        group.setJoiner(ConditionLogicEnum.OR);

        List<ConditionGroupReqVO> normalized = tagFormRouter.normalizeFrameGrouping(List.of(group));

        assertEquals(1, normalized.size());
        ConditionGroupReqVO wrapper = normalized.get(0);
        assertEquals(ConditionLogicEnum.OR, wrapper.getJoiner());
        assertEquals(2, wrapper.getChildren().size());
        // 首个生成组（EGO 行域）携带原子组的 children
        assertEquals(1, wrapper.getChildren().get(0).getChildren().size());
        assertEquals(clusterB, wrapper.getChildren().get(0).getChildren().get(0));
    }

    // ==================== 辅助 ====================

    private static ConditionGroupReqVO singleGroup(String field) {
        return ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(leaf(field)), List.of());
    }

    private static ConditionReqVO leaf(String field) {
        return leaf(field, ConditionOperatorEnum.EQ, ConditionValueTypeEnum.STRING, "v");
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

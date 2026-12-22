package com.deepway.adc.datamini.service.adapter.tagging;

import com.deepway.adc.datamini.config.TagScopeProperties;
import com.deepway.adc.datamini.controller.vo.clip.ConditionGroupReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ConditionReqVO;
import com.deepway.adc.datamini.enums.ConditionLogicEnum;
import com.deepway.adc.datamini.enums.ConditionOperatorEnum;
import com.deepway.adc.datamini.service.dto.query.TagScope;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;

/**
 * 帧范围计算单元提取器 — 从请求原始 tagFilter（归一化/折叠之前）提取可独立计算
 * 命中首尾 frame_ts 的条件单元，供 COMBINE 帧范围补查渲染聚合 SQL
 * <p>
 * 提取规则（与 {@link TagFormRouter#normalizeFrameGrouping} 的 identityActive 跟随语义一致）：
 * <ul>
 *   <li>AND 组：身份锚（identity-tag-codes 精确清单）开启新 TARGET 单元，其后非锚叶子
 *       （TARGET/FRAME 属性）跟随最近左侧锚；纯 EGO 叶子每个独立成 EGO 单元并结束身份跟随；
 *       无锚的纯 TARGET 叶子同组合并为一个 TARGET 单元；其余（纯 FRAME / 多范围 / 未知）
 *       独立成 EGO 单元（clip 级合并）</li>
 *   <li>OR 组：整组一个单元，scope 按叶子范围并集（含 TARGET 则 TARGET），组结构原样保留</li>
 *   <li>否定（NOT_IN / NOT_IN_ALL）叶子不产生单元；身份簇内出现否定时整个簇跳过，
 *       OR 组含否定时整体跳过（"不满足"无命中帧语义）</li>
 *   <li>children 子组递归处理；只读入参，不修改原条件树</li>
 * </ul>
 * 仅在候选查询通过协议校验之后调用；身份锚边界与 {@code AbstractTagTableQueryBuilder}
 * 同源（同一 identity-tag-codes 配置），以单测锁定一致。
 */
@Slf4j
@Component
public class TagFrameRangeUnitExtractor {

    /** 单元上限：防聚合 SQL 列数随条件数膨胀（超出部分不计算帧范围） */
    static final int MAX_UNITS = 20;

    @Resource
    private TagScopeRegistry tagScopeRegistry;
    @Resource
    private TagScopeProperties tagScopeProperties;

    /**
     * 提取帧范围计算单元；无标签条件或全部条件不可计算时返回空列表
     *
     * @param tagFilter 请求原始条件分组（组间左结合折叠，此处只读）
     * @return 不可变单元列表（unitNo 从 1 连续编号，超上限截断并 WARN）
     */
    public List<TagFrameRangeUnit> extract(List<ConditionGroupReqVO> tagFilter) {
        if (tagFilter == null || tagFilter.isEmpty()) {
            return List.of();
        }
        List<TagFrameRangeUnit> collected = new ArrayList<>();
        for (ConditionGroupReqVO group : tagFilter) {
            collectGroup(group, collected);
        }
        if (collected.size() > MAX_UNITS) {
            log.warn("Tag frame range units {} exceed cap {}, extra units are skipped", collected.size(), MAX_UNITS);
            collected = new ArrayList<>(collected.subList(0, MAX_UNITS));
        }
        List<TagFrameRangeUnit> numbered = new ArrayList<>(collected.size());
        for (int i = 0; i < collected.size(); i++) {
            TagFrameRangeUnit unit = collected.get(i);
            numbered.add(new TagFrameRangeUnit(i + 1, unit.getScope(), unit.getPredicate(), unit.getLeafs()));
        }
        return List.copyOf(numbered);
    }

    private void collectGroup(ConditionGroupReqVO group, List<TagFrameRangeUnit> out) {
        if (group == null) {
            return;
        }
        ConditionLogicEnum logic = group.getLogic() != null ? group.getLogic() : ConditionLogicEnum.AND;
        if (logic == ConditionLogicEnum.OR) {
            // OR 组整体一个单元（组内任一命中即命中），含否定时"不满足"无帧语义 → 整组跳过；
            // 含多值 IN_ALL 时值间 AND 无单行级帧语义 → 整组跳过（单值 List 等价 CONTAINS，透传）
            List<ConditionReqVO> leafs = collectLeafs(group);
            if (leafs.isEmpty() || hasNegation(leafs) || hasMultiValueInAll(leafs)) {
                return;
            }
            out.add(new TagFrameRangeUnit(0, scopeOfLeafs(leafs), group, List.copyOf(leafs)));
            return;
        }
        collectAndGroup(group, out);
        if (group.getChildren() != null) {
            for (ConditionGroupReqVO child : group.getChildren()) {
                collectGroup(child, out);
            }
        }
    }

    private void collectAndGroup(ConditionGroupReqVO group, List<TagFrameRangeUnit> out) {
        List<ConditionReqVO> conditions = group.getConditions();
        if (conditions == null || conditions.isEmpty()) {
            return;
        }
        List<ConditionReqVO> cluster = null;
        List<ConditionReqVO> anchorlessTarget = null;
        for (ConditionReqVO cond : conditions) {
            if (cond == null || cond.getField() == null) {
                continue;
            }
            if (isIdentityAnchor(cond.getField())) {
                flushCluster(cluster, out);
                cluster = new ArrayList<>();
                cluster.add(cond);
                continue;
            }
            EnumSet<TagScope> scopes = tagScopeRegistry.scopeOf(cond.getField());
            boolean pureEgo = scopes.contains(TagScope.EGO) && !scopes.contains(TagScope.TARGET);
            boolean pureTarget = scopes.contains(TagScope.TARGET) && !scopes.contains(TagScope.EGO);
            if (isNegative(cond)) {
                // 否定叶子（NOT_IN 存在性 / NOT_IN_ALL 全称）不产生单元；身份跟随被打断
                //（簇内含否定整体跳过），无锚 TARGET 合并单元不受影响
                cluster = null;
                continue;
            }
            if (isMultiValueInAll(cond)) {
                // 值间 AND 无法表达为单行级帧语义谓词：补查显式排除（对齐否定叶子），禁止静默产出错误首尾帧证据
                log.warn("IN_ALL leaf '{}' is excluded from frame range evidence"
                        + " (value-level AND has no single-row semantics)", cond.getField());
                cluster = null;
                continue;
            }
            if (pureEgo) {
                flushCluster(cluster, out);
                cluster = null;
                out.add(singleUnit(TagScope.EGO, cond));
            } else if (cluster != null) {
                cluster.add(cond);
            } else if (pureTarget) {
                if (anchorlessTarget == null) {
                    anchorlessTarget = new ArrayList<>();
                }
                anchorlessTarget.add(cond);
            } else {
                // 纯 FRAME / 多范围 / 未知：行域不明，按 clip 级合并求值
                out.add(singleUnit(TagScope.EGO, cond));
            }
        }
        flushCluster(cluster, out);
        if (anchorlessTarget != null && !anchorlessTarget.isEmpty()) {
            out.add(new TagFrameRangeUnit(0, TagScope.TARGET,
                    ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.copyOf(anchorlessTarget), List.of()),
                    List.copyOf(anchorlessTarget)));
        }
    }

    /** 身份簇收口：簇内含否定时整体跳过，否则合成 AND 组落 TARGET 单元 */
    private void flushCluster(List<ConditionReqVO> cluster, List<TagFrameRangeUnit> out) {
        if (cluster == null || cluster.isEmpty()) {
            return;
        }
        if (hasNegation(cluster)) {
            return;
        }
        out.add(new TagFrameRangeUnit(0, TagScope.TARGET,
                ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.copyOf(cluster), List.of()),
                List.copyOf(cluster)));
    }

    private TagFrameRangeUnit singleUnit(TagScope scope, ConditionReqVO cond) {
        return new TagFrameRangeUnit(0, scope,
                ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(cond), List.of()),
                List.of(cond));
    }

    /** 递归收集子树全部叶子（OR 单元 negation 检查与 scope 并集用） */
    private List<ConditionReqVO> collectLeafs(ConditionGroupReqVO group) {
        List<ConditionReqVO> leafs = new ArrayList<>();
        collectLeafsInto(group, leafs);
        return leafs;
    }

    private void collectLeafsInto(ConditionGroupReqVO group, List<ConditionReqVO> leafs) {
        if (group == null) {
            return;
        }
        if (group.getConditions() != null) {
            for (ConditionReqVO cond : group.getConditions()) {
                if (cond != null && cond.getField() != null) {
                    leafs.add(cond);
                }
            }
        }
        if (group.getChildren() != null) {
            for (ConditionGroupReqVO child : group.getChildren()) {
                collectLeafsInto(child, leafs);
            }
        }
    }

    private boolean hasNegation(List<ConditionReqVO> leafs) {
        for (ConditionReqVO cond : leafs) {
            if (isNegative(cond)) {
                return true;
            }
        }
        return false;
    }

    /** 否定算子：NOT_IN（存在性）与 NOT_IN_ALL（全称）均无单行级命中帧语义 */
    private boolean isNegative(ConditionReqVO cond) {
        return cond.getOperator() == ConditionOperatorEnum.NOT_IN
                || cond.getOperator() == ConditionOperatorEnum.NOT_IN_ALL;
    }

    private boolean hasMultiValueInAll(List<ConditionReqVO> leafs) {
        for (ConditionReqVO cond : leafs) {
            if (isMultiValueInAll(cond)) {
                return true;
            }
        }
        return false;
    }

    /** 多值 IN_ALL（值间 AND）：无单行级帧语义；单值 List 等价 CONTAINS，不算 */
    private boolean isMultiValueInAll(ConditionReqVO cond) {
        return cond.getOperator() == ConditionOperatorEnum.IN_ALL
                && cond.getValue() instanceof List<?> list
                && list.size() > 1;
    }

    /** 叶子范围并集：含 TARGET 则 TARGET（目标物行求值），否则 EGO（clip 级合并） */
    private TagScope scopeOfLeafs(List<ConditionReqVO> leafs) {
        for (ConditionReqVO cond : leafs) {
            if (tagScopeRegistry.scopeOf(cond.getField()).contains(TagScope.TARGET)) {
                return TagScope.TARGET;
            }
        }
        return TagScope.EGO;
    }

    /** 身份锚判定与 AbstractTagTableQueryBuilder 同口径：identity-tag-codes 精确清单，空清单不生效 */
    private boolean isIdentityAnchor(String field) {
        List<String> codes = tagScopeProperties.getIdentityTagCodes();
        return field != null && codes != null && codes.contains(field);
    }
}

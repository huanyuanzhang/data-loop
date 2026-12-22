package com.deepway.adc.datamini.service.adapter.tagging;

import com.deepway.adc.datamini.controller.vo.clip.ConditionReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ConditionGroupReqVO;
import com.deepway.adc.datamini.enums.ConditionLogicEnum;
import com.deepway.adc.datamini.enums.ConditionOperatorEnum;
import com.deepway.adc.datamini.enums.QueryEngineErrorCodeEnum;
import com.deepway.adc.datamini.config.TagScopeProperties;
import com.deepway.adc.datamini.service.dto.query.TagScope;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * 标签查询形态路由（设计文档 2.2 / 2.4 / 2.7 / 2.9）— 归一化 + 形态判定 + target_id 谓词决策
 * <p>
 * 只读依赖 {@link TagScopeRegistry}（范围表），无副作用，可安全地在 adapter 与引擎两侧重复调用。
 * <ul>
 *   <li>归一化：条件树 → 顶层 AND 之下的分支列表（顶层 OR 整树为单分支）</li>
 *   <li>形态判定：A clip 单阶段 / B clip→frame 两阶段 / C frame 单阶段驱动（本期拒绝 20005）</li>
 *   <li>target_id 谓词（v5 DWD）：行域分组自带 target_id 谓词
 *       （EGO→IS NULL / TARGET→IS NOT NULL / NONE 不限行），由渲染层落为行级条件</li>
 *   <li>否定条件：OR 组内 TARGET/FRAME 否定 → 20004；其余 TARGET/FRAME 否定 → 集合差（negTargetFrame）</li>
 * </ul>
 */
@Component
public class TagFormRouter {

    /** 归一化行域键：自车行域（纯 EGO 范围条件） */
    private static final String EGO_GROUP_KEY = "EGO";
    /** 归一化行域键：参与者行域（纯 TARGET 范围条件） */
    private static final String TARGET_GROUP_KEY = "TARGET";
    /** 块树结构上限（设计文档 §5.7）：任一 OR 组成员数（conditions + children）≤ 8，防 UNION 分支爆炸 */
    private static final int MAX_OR_BRANCHES = 8;
    /** 块树结构上限（设计文档 §5.7）：组嵌套深度 ≤ 3（顶层组为第 1 层），防 IN 交嵌套 SQL 爆炸 */
    private static final int MAX_BLOCK_DEPTH = 3;
    /** 归一化行域键前缀：FRAME 条件按 tagPath 一级父类占位，锚定到同父类 EGO/TARGET 行域组 */
    private static final String FRAME_KEY_PREFIX = "FRAME:";
    /** 归一化行域键：未知 / 多范围条件（行域不明，独立组保守处理） */
    private static final String UNKNOWN_GROUP_KEY = "UNKNOWN";

    @Resource
    private TagScopeRegistry tagScopeRegistry;
    @Resource
    private TagScopeProperties tagScopeProperties;

    /**
     * 归一化 tagFilter 条件分组（2.10 前置处理）：同一组内混合多个行域的条件时，按行域拆分——
     * 纯 EGO 范围条件归自车组、纯 TARGET 范围条件归参与者组，FRAME 条件按 tagPath 一级父类
     * 锚定到同父类的 EGO/TARGET 组（一级父类下存在 EGO 条件 → 自车组，存在 TARGET 条件 →
     * 参与者组，两方均无或冲突 → 保持独立），保证 frame 阶段2 同组条件在 frame 表同一行域
     * 同帧共现验证（自车组：EGO 条件与自车 FRAME 条件在自车行共现；参与者组：TARGET 条件与
     * 参与者 FRAME 条件在参与者行共现；不同行域的条件行级 AND 无法共现，必须组间求交）。
     * 拆分仅在组内进行、不跨组合并：各组条件均单一行域时保留原组边界（数据不动）。
     * <p>
     * 处理范围：仅各组顶层 conditions 中的条件；children 子组原样保留
     * （子组多为 OR 结构，拆分会改变组内语义，仅顶层组间 AND 拆分安全）。
     * OR 组不拆（拆分会把组内 OR 改写为组间 AND，语义破坏），与 {@link #splitByRowDomain}
     * 的保守策略一致：OR 组整体保留，行域判定交由渲染层（统一宽表路径整树进行域组）。
     * <p>
     * 仅当存在组内多行域拆分时才返回新分组列表；null / 空列表 /
     * 无 FRAME 条件 / 各组条件均单一行域均原样返回入参（数据不动）。
     *
     * @param tagFilter 原始分组列表（组间按 joiner 左结合折叠，无 joiner 即组间 AND）
     * @return 归一化后的分组列表；无需调整时返回原列表（同一性保证，调用方可直接引用比较）
     */
    public List<ConditionGroupReqVO> normalizeFrameGrouping(List<ConditionGroupReqVO> tagFilter) {
        if (tagFilter == null || tagFilter.isEmpty()) {
            return tagFilter;
        }
        // 组内收集：按行域键分组（LinkedHashMap 保持首次出现顺序）；
        // FRAME 条件先按一级父类占位，待收集完 EGO/TARGET 锚定父类后再并入对应行域组
        List<ConditionGroupReqVO> result = new ArrayList<>(tagFilter.size());
        boolean changed = false;
        for (ConditionGroupReqVO group : tagFilter) {
            if (group == null || group.getConditions() == null || group.getConditions().isEmpty()) {
                result.add(group); // 无可处理叶子（含纯 children 容器组，如 A OR (B AND C) 的嵌套表达）→ 原样保留
                continue;
            }
            if (group.getLogic() == ConditionLogicEnum.OR) {
                // OR 组不拆：拆分会把组内 OR 改写为组间 AND（语义破坏），整体保留
                result.add(group);
                continue;
            }
            List<String> domainKeys = new ArrayList<>(group.getConditions().size());
            Set<String> egoParents = new LinkedHashSet<>();
            Set<String> targetParents = new LinkedHashSet<>();
            boolean identityActive = false;
            for (ConditionReqVO cond : group.getConditions()) {
                EnumSet<TagScope> scopes = tagScopeRegistry.scopeOf(cond.getField());
                String parent = extractTopLevelParent(cond.getTagPath());
                String key;
                if (isIdentityAnchor(cond.getField())) {
                    identityActive = true;
                    key = TARGET_GROUP_KEY;
                    if (parent != null) {
                        targetParents.add(parent);
                    }
                } else if (scopes.contains(TagScope.FRAME)) {
                    // 身份之后的属性优先跟随身份，不依赖 tagPath 父类，避免拆散目标物描述。
                    key = identityActive ? TARGET_GROUP_KEY : FRAME_KEY_PREFIX + parent;
                } else if (scopes.contains(TagScope.EGO) && !scopes.contains(TagScope.TARGET)) {
                    identityActive = false;
                    key = EGO_GROUP_KEY; // 自车行域
                    if (parent != null) {
                        egoParents.add(parent);
                    }
                } else if (scopes.contains(TagScope.TARGET) && !scopes.contains(TagScope.EGO)) {
                    key = TARGET_GROUP_KEY; // 参与者行域
                    if (parent != null) {
                        targetParents.add(parent);
                    }
                } else {
                    key = UNKNOWN_GROUP_KEY; // 未知 / 多范围：行域不明，保守独立组
                }
                domainKeys.add(key);
            }
            // FRAME 锚定：一级父类下存在 EGO 条件 → 自车组；存在 TARGET 条件 → 参与者组；
            // 两方均无（或冲突）→ 保持独立（不臆测行域，避免误合并导致行级 AND 恒空）
            Map<String, List<ConditionReqVO>> merged = new LinkedHashMap<>();
            // 必须按原始叶子顺序归并，不能先 TARGET 后 FRAME；身份锚与跟随属性的相对顺序承载簇语义。
            for (int i = 0; i < domainKeys.size(); i++) {
                String key = domainKeys.get(i);
                if (key.startsWith(FRAME_KEY_PREFIX)) {
                    String parent = extractTopLevelParent(group.getConditions().get(i).getTagPath());
                    boolean egoAnchored = parent != null && egoParents.contains(parent);
                    boolean targetAnchored = parent != null && targetParents.contains(parent);
                    if (egoAnchored && !targetAnchored) {
                        key = EGO_GROUP_KEY;
                    } else if (targetAnchored && !egoAnchored) {
                        key = TARGET_GROUP_KEY;
                    }
                }
                merged.computeIfAbsent(key, k -> new ArrayList<>()).add(group.getConditions().get(i));
            }
            if (merged.size() <= 1) {
                // 组内条件同属一个行域（或无 FRAME）→ 原样保留，不跨组合并、不拆分
                result.add(group);
                continue;
            }
            // 组内多个行域：同组拆为相邻独立组（组间 AND，语义不变），
            // children 原子组保留在首个生成组（与原条件 AND 组合语义不变）
            changed = true;
            List<ConditionGroupReqVO> splitGroups = new ArrayList<>(merged.size());
            boolean first = true;
            for (Map.Entry<String, List<ConditionReqVO>> entry : merged.entrySet()) {
                if (first) {
                    splitGroups.add(ConditionGroupReqVO.of(group.getLogic(), entry.getValue(), group.getChildren()));
                    first = false;
                } else {
                    splitGroups.add(ConditionGroupReqVO.of(ConditionLogicEnum.AND, entry.getValue(), List.of()));
                }
            }
            if (group.getJoiner() != ConditionLogicEnum.OR) {
                result.addAll(splitGroups);
                continue;
            }
            // joiner 组拆分会切断其与前一累积块的 OR 连接（左结合折叠语义，§4.2）：
            // 拆分部分包装为携带原 joiner 的合成 AND 组，折叠层将其整体并入前一累积块，
            // 行域拆分层递归展开纯 AND 容器，各子组保留自己的 target_id 谓词
            ConditionGroupReqVO wrapper = ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(), splitGroups);
            wrapper.setJoiner(group.getJoiner());
            result.add(wrapper);
        }
        return changed ? result : tagFilter;
    }

    /**
     * 取 tagPath 的一级父类（第一个小数点前的部分）
     * <p>例如 {@code "cate_ego.cate_ego_basic_status.tag_ego_speed"} → {@code "cate_ego"}</p>
     *
     * @return 一级父类；tagPath 为 null / 空时返回 null
     */
    private String extractTopLevelParent(String tagPath) {
        if (tagPath == null || tagPath.isEmpty()) {
            return null;
        }
        int dotIndex = tagPath.indexOf('.');
        return dotIndex == -1 ? tagPath : tagPath.substring(0, dotIndex);
    }

    /**
     * 对 tag 条件分组列表执行归一化 + 形态判定，产出执行形态与各阶段条件
     * <p>
     * 入参为分组列表（组间 AND 求交，组内保留自身 AND/OR 结构）。内部包装为合成顶层 AND 树
     * 复用单树归一化逻辑；同时保留分组边界产出 {@link TagQueryForm#frameGroups()}，
     * 供 frame 阶段2 按组查询（同组条件同查询，组间分别查询后求交）。
     */
    public TagQueryForm route(List<ConditionGroupReqVO> tagFilter) {
        if (tagFilter == null || tagFilter.isEmpty()) {
            return new TagQueryForm(QueryForm.CLIP_ONLY, List.of(), List.of(), List.of(),
                    TargetIdPredicate.NONE, List.of(), List.of(), List.of(), null, null);
        }

        // 0. 分组列表 → 合成顶层 AND 树：组间 AND，组内保持自身结构（children 为分组列表）
        ConditionGroupReqVO synthetic = ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(), tagFilter);

        // 1. 归一化为分支列表
        List<ConditionGroupReqVO> branches = normalize(synthetic);

        // 2. 收集未知 / 多范围 tagCode（去重保序）
        Set<String> unknownTags = new LinkedHashSet<>();
        Set<String> multiScopeTags = new LinkedHashSet<>();
        for (ConditionGroupReqVO branch : branches) {
            for (ConditionReqVO cond : collectConditions(branch)) {
                EnumSet<TagScope> scopes = tagScopeRegistry.scopeOf(cond.getField());
                if (scopes.isEmpty()) {
                    unknownTags.add(cond.getField());
                } else if (scopes.size() > 1) {
                    multiScopeTags.add(cond.getField());
                }
            }
        }

        // 3. OR 组内 TARGET/FRAME 否定 → 20004（不静默降级，见 2.7 / 2.9）
        String orNegationTag = findOrNegationTag(synthetic);
        if (orNegationTag != null) {
            return rejected(QueryEngineErrorCodeEnum.FORM_REJECTED_OR_NEGATION.getValue(),
                    "不支持在 OR 条件组内使用目标物或帧级的「不包含」类条件，请调整查询条件；涉及标签：" + orNegationTag);
        }

        // 4. 分支范围与形态判定（2.2 第二步）
        boolean hasFrame = false;
        boolean separable = true;
        boolean hasNonFrameBranch = false;
        List<ConditionGroupReqVO> nonFrameBranches = new ArrayList<>();
        List<ConditionGroupReqVO> allBranches = new ArrayList<>();
        List<ConditionGroupReqVO> negTargetFrame = new ArrayList<>();

        for (ConditionGroupReqVO branch : branches) {
            EnumSet<TagScope> scopes = branchScopes(branch);
            boolean branchHasFrame = scopes.contains(TagScope.FRAME);
            boolean branchNegation = containsNegTargetFrame(branch);

            if (branchHasFrame) {
                hasFrame = true;
            }
            if (!branchHasFrame) {
                hasNonFrameBranch = true;
            }
            // separable：分支范围要么 ⊆ {EGO, TARGET}，要么 ⊆ {FRAME}（2.2）
            boolean pureEgoTarget = !branchHasFrame;
            boolean pureFrame = branchHasFrame && !scopes.contains(TagScope.EGO) && !scopes.contains(TagScope.TARGET);
            if (!pureEgoTarget && !pureFrame) {
                separable = false;
            }
            // 否定分支走集合差：分支整体从各阶段 SQL 剔除（2.7），但分支内非否定叶子
            // （EGO 普通条件 / EGO 否定）必须保留在阶段 SQL——「A AND NOT B」语义中 A 仍须行级求值。
            // OR 组内的 TARGET/FRAME 否定已在第 3 步 20004 拦截，此处分支必为纯 AND 语义，可安全拆分。
            if (branchNegation) {
                negTargetFrame.add(branch);
                ConditionGroupReqVO remainder = stripNegTargetFrameLeaves(branch);
                if (remainder != null) {
                    allBranches.add(remainder);
                    if (!branchHasFrame) {
                        nonFrameBranches.add(remainder);
                    }
                }
                continue;
            }
            allBranches.add(branch);
            if (!branchHasFrame) {
                nonFrameBranches.add(branch);
            }
        }

        QueryForm form;
        if (hasFrame) {
            form = (separable && hasNonFrameBranch) ? QueryForm.CLIP_THEN_FRAME : QueryForm.FRAME_DRIVEN;
        } else {
            form = QueryForm.CLIP_ONLY;
        }
        // 2.9：含 FRAME 的多范围 tagCode 保守走形态 C（frame 表全能表单表求值）
        boolean multiScopeContainsFrame = multiScopeTags.stream()
                .anyMatch(t -> tagScopeRegistry.scopeOf(t).contains(TagScope.FRAME));
        if (multiScopeContainsFrame) {
            form = QueryForm.FRAME_DRIVEN;
        }

        // 5. 形态 C 且开关关闭 → 20005（R3：frame-driven-enabled 本期永久 false）
        if (form == QueryForm.FRAME_DRIVEN && !tagScopeProperties.isFrameDrivenEnabled()) {
            List<String> frameTags = new ArrayList<>();
            for (ConditionGroupReqVO branch : branches) {
                for (ConditionReqVO cond : collectConditions(branch)) {
                    if (tagScopeRegistry.scopeOf(cond.getField()).contains(TagScope.FRAME)) {
                        frameTags.add(cond.getField());
                    }
                }
            }
            return rejected(QueryEngineErrorCodeEnum.FORM_REJECTED_FRAME_DRIVEN.getValue(),
                    "当前条件仅能在帧级数据上求值，该查询已被限流策略拒绝，请补充自车或目标物条件；涉及标签："
                            + String.join(",", new LinkedHashSet<>(frameTags)));
        }

        // 6. target_id 谓词（2.4 保守规则，永不漏召）
        TargetIdPredicate predicate = resolveTargetIdPredicate(branches, unknownTags, multiScopeTags, synthetic);

        // 7. frame 阶段2 按组查询分组（2.10）：保留原始分组边界，剔除 TARGET/FRAME 否定叶子，
        //    且只保留含 FRAME 范围条件的分组——同组条件在 frame 表同查询组合（组内行级 AND，
        //    同帧共现），组间分别查询后求交；纯 EGO/TARGET 分组已在阶段1（clip 表）求值，
        //    阶段2 仅需帧级共现验证，对无 FRAME 条件的分组重复 frame 查询既冗余又会误收窄。
        List<ConditionGroupReqVO> frameGroups = new ArrayList<>();
        for (ConditionGroupReqVO group : tagFilter) {
            ConditionGroupReqVO stripped = stripNegTargetFrameLeaves(group);
            if (stripped != null && containsFrameScope(stripped)) {
                frameGroups.add(stripped);
            }
        }

        return new TagQueryForm(form, nonFrameBranches, allBranches, negTargetFrame, predicate,
                List.copyOf(unknownTags), List.copyOf(multiScopeTags), frameGroups, null, null);
    }

    /**
     * 按行域拆分条件分组（统一宽表查询前置）：先拆出自车行域条件单独成组，剩余条件按范围并集
     * 判定所属行域，产出「target_id 谓词 + 条件分组」对，分组内部结构（含 AND/OR 子组）原样保留
     * <p>
     * 统一宽表按 {@code target_id} 拆行——自车行（{@code target_id IS NULL}，{@code frame_tags}
     * 为自车帧级标签）与参与者行（{@code target_id IS NOT NULL}，{@code extra_tags} /
     * {@code frame_tags} 为该目标物的标签），{@code scene_tags}（EGO 范围）在两种行上冗余一致。
     * 因此不能把条件按范围打散成三份下发——TARGET/FRAME 条件被拆开后行级 AND 会跨行恒空，
     * 只能按行域整组下发：
     * <ul>
     *   <li>自车行域条件先单独成组 → 自车行，{@link TargetIdPredicate#IS_NULL}：纯 EGO 条件
     *       （{@code scene_tags} 在自车行与全部参与者行冗余一致，只需在自车行求值一次，不必随
     *       参与者组在每个 target 行重复求值）与其一级父类下的自车 FRAME 条件
     *       （自车帧级标签只在自车行的 {@code frame_tags}）</li>
     *   <li>剩余条件含 TARGET 范围（不论是否含 FRAME）→ 参与者行，{@link TargetIdPredicate#IS_NOT_NULL}
     *       （TARGET 条件渲染 extra_tags、该组 FRAME 条件渲染同一参与者行的 frame_tags）</li>
     *   <li>剩余条件含 EGO 而无 TARGET（OR 组等不可拆场景）→ 自车行，{@link TargetIdPredicate#IS_NULL}</li>
     *   <li>其余（纯 FRAME / 未知）→ {@link TargetIdPredicate#NONE}：行域不明
     *       （键本身已区分自车/参与者帧标签），加谓词只会漏召</li>
     * </ul>
     * 自车行域拆分仅作用于 AND 组的顶层条件：OR 组拆开会把 OR 改写为组间 AND（语义错），
     * children 子组保留自身边界；纯 AND 容器递归拆分，各子组分别判定行域，不能继承整树范围并集。
     * 组内条件全属自车行域时原组直接下发（数据不动）。
     * <p>
     * 多个行域组（如自车组 + 多个参与者条件组）由 {@link TaggingQueryBuilder} 渲染为组间 OR 预过滤 +
     * 按 clip_id 跨行求交，保证「同组条件同行共现、组间 clip 级求交」。
     * <p>
     * 与 {@link #route(List)} 的形态判定（2.2）无关：本方法只判定行域，不产生任何拒绝/裁剪。
     *
     * @param tagFilter 条件分组列表（组间 AND 求交，可为 null）
     * @return 行域分组列表（不可变）；无叶子条件的分组已剔除
     */
    public List<RowDomainGroup> splitByRowDomain(List<ConditionGroupReqVO> tagFilter) {
        if (tagFilter == null || tagFilter.isEmpty()) {
            return List.of();
        }
        List<RowDomainGroup> result = new ArrayList<>(tagFilter.size());
        for (ConditionGroupReqVO group : tagFilter) {
            if (group == null) {
                continue;
            }
            // 纯 AND 容器表达 clip 集合求交，不能把子组范围并集当作一个行域。
            if (group.getLogic() != ConditionLogicEnum.OR
                    && (group.getConditions() == null || group.getConditions().isEmpty())) {
                result.addAll(splitByRowDomain(group.getChildren()));
                continue;
            }
            // 自车行域条件（纯 EGO + 锚定到 EGO 的自车 FRAME）单独成组落自车行，只求值一次
            List<ConditionReqVO> egoDomain = extractEgoDomainConditions(group);
            if (egoDomain.isEmpty()) {
                addRowDomainGroup(result, group);
                continue;
            }
            List<ConditionReqVO> rest = new ArrayList<>(group.getConditions());
            rest.removeAll(egoDomain);
            List<ConditionGroupReqVO> children = group.getChildren() != null ? group.getChildren() : List.of();
            if (rest.isEmpty() && children.isEmpty()) {
                // 整组均为自车行域条件 → 原组直接落自车行（数据不动）
                result.add(new RowDomainGroup(TargetIdPredicate.IS_NULL, group));
                continue;
            }
            result.add(new RowDomainGroup(TargetIdPredicate.IS_NULL,
                    ConditionGroupReqVO.of(ConditionLogicEnum.AND, egoDomain, List.of())));
            result.addAll(splitByRowDomain(List.of(ConditionGroupReqVO.of(group.getLogic(), rest, children))));
        }
        return List.copyOf(result);
    }

    /**
     * 按剩余条件的范围并集判定 target_id 谓词并产出行域组；无叶子条件的组不产出
     * （只剩 target_id 谓词会退化为分区全扫）
     */
    private void addRowDomainGroup(List<RowDomainGroup> result, ConditionGroupReqVO group) {
        List<ConditionReqVO> leafs = collectConditions(group);
        if (leafs.isEmpty()) {
            return;
        }
        boolean hasEgo = false;
        boolean hasTarget = false;
        for (ConditionReqVO cond : leafs) {
            EnumSet<TagScope> scopes = tagScopeRegistry.scopeOf(cond.getField());
            hasEgo |= scopes.contains(TagScope.EGO);
            hasTarget |= scopes.contains(TagScope.TARGET);
        }
        TargetIdPredicate predicate;
        if (hasTarget) {
            predicate = TargetIdPredicate.IS_NOT_NULL;
        } else if (hasEgo) {
            predicate = TargetIdPredicate.IS_NULL;
        } else {
            predicate = TargetIdPredicate.NONE;
        }
        result.add(new RowDomainGroup(predicate, group));
    }

    /**
     * 提取组内自车行域的顶层条件：纯 EGO 条件 + 归属自车的 FRAME 条件
     * <p>
     * FRAME 条件归属判定：组内有纯 EGO 条件且无任何 TARGET 范围条件时整组即自车行域，全部 FRAME 条件归自车；
     * 组内含 TARGET 条件时按 tagPath 一级父类锚定（父类下有纯 EGO 条件且无纯 TARGET 条件 → 自车），
     * 无法锚定的 FRAME 条件留在剩余组（不臆测行域，避免误判导致行级 AND 恒空）；
     * 无 EGO 锚点的纯 FRAME 组不归自车（帧标签可能属参与者行，加 IS NULL 会恒空漏召）。
     *
     * @return 自车行域条件（保序）；OR 组（拆开会把 OR 改写为 AND，语义错）与无顶层条件的组返回空列表
     */
    private List<ConditionReqVO> extractEgoDomainConditions(ConditionGroupReqVO group) {
        ConditionLogicEnum logic = group.getLogic() != null ? group.getLogic() : ConditionLogicEnum.AND;
        if (logic != ConditionLogicEnum.AND || group.getConditions() == null || group.getConditions().isEmpty()) {
            return List.of();
        }
        boolean groupHasTarget = false;
        boolean groupHasPureEgo = false;
        Set<String> egoParents = new LinkedHashSet<>();
        Set<String> targetParents = new LinkedHashSet<>();
        for (ConditionReqVO cond : collectConditions(group)) {
            EnumSet<TagScope> scopes = tagScopeRegistry.scopeOf(cond.getField());
            groupHasTarget |= scopes.contains(TagScope.TARGET);
            if (scopes.contains(TagScope.FRAME)) {
                continue;
            }
            groupHasPureEgo |= scopes.equals(EnumSet.of(TagScope.EGO));
            String parent = extractTopLevelParent(cond.getTagPath());
            if (parent == null) {
                continue;
            }
            if (scopes.contains(TagScope.EGO) && !scopes.contains(TagScope.TARGET)) {
                egoParents.add(parent);
            } else if (scopes.contains(TagScope.TARGET) && !scopes.contains(TagScope.EGO)) {
                targetParents.add(parent);
            }
        }
        List<ConditionReqVO> egoDomain = new ArrayList<>();
        boolean identityActive = false;
        for (ConditionReqVO cond : group.getConditions()) {
            EnumSet<TagScope> scopes = tagScopeRegistry.scopeOf(cond.getField());
            if (isIdentityAnchor(cond.getField())) {
                identityActive = true;
                continue;
            }
            if (scopes.contains(TagScope.FRAME)) {
                if (identityActive) {
                    continue;
                }
                if (groupHasPureEgo && !groupHasTarget) {
                    egoDomain.add(cond); // 组内有 EGO 锚点且无 TARGET → 帧级条件只能落自车行
                    continue;
                }
                String parent = extractTopLevelParent(cond.getTagPath());
                if (parent != null && egoParents.contains(parent) && !targetParents.contains(parent)) {
                    egoDomain.add(cond);
                }
            } else if (scopes.equals(EnumSet.of(TagScope.EGO))) {
                identityActive = false;
                egoDomain.add(cond); // 纯 EGO：所有行冗余一致，取自车行求值一次
            }
        }
        return egoDomain;
    }

    /** 身份边界只由配置中的完整 tagCode 决定，不根据分类、路径或字段前缀推断。 */
    private boolean isIdentityAnchor(String field) {
        List<String> codes = tagScopeProperties != null ? tagScopeProperties.getIdentityTagCodes() : null;
        return field != null && codes != null && codes.contains(field);
    }

    /**
     * 跨行域 OR 块行域一致性校验（tag-filter-or-combine-design.md §4.3 / §5.7）：
     * 递归检查条件树中每个 OR 组，块内叶子同时含纯 EGO（scene_tags）与纯 TARGET（extra_tags）
     * 行域条件即为跨行域；当前采用 clip 集合级 UNION 编译以保留各分支行域及跨行约束。
     * Phase 1（cross-domain-or-enabled=false）拒绝 20007；开关开启后放开，
     * 由 {@link TaggingQueryBuilder} 块级编译器处理。
     * <p>
     * 未知 / 多范围 / 纯 FRAME 叶子不单独触发拒绝，所在组仍沿用现有行域判定（§5.7）。
     * 开关开启时对存在跨行域 OR 块（需要集合级编译）的树执行结构上限守卫
     * （{@link #validateBlockTree}：块树深度 ≤ 3、OR 分支数 ≤ 8），存量形态零扰动。
     *
     * @param tagFilter 折叠后的顶层分组列表（可为 null）
     * @return null = 通过；非空 = 「20007:文案」拒绝串（adapter 错误串 / 引擎预检共用）
     */
    public String validateCrossDomainOr(List<ConditionGroupReqVO> tagFilter) {
        if (tagScopeProperties.isCrossDomainOrEnabled()) {
            // Phase 2 放开：由块级布尔编译器以 UNION 表达（结构上限仅对需要集合级编译的树生效）
            if (tagFilter == null) {
                return null;
            }
            for (ConditionGroupReqVO group : tagFilter) {
                if (findCrossDomainOrTag(group) != null) {
                    return validateBlockTree(tagFilter);
                }
            }
            return null;
        }
        if (tagFilter == null) {
            return null;
        }
        for (ConditionGroupReqVO group : tagFilter) {
            String tags = findCrossDomainOrTag(group);
            if (tags != null) {
                return QueryEngineErrorCodeEnum.FORM_REJECTED_CROSS_DOMAIN_OR.error(
                        "OR 条件块内包含分属自车行/参与者行的条件，暂不支持，请调整查询条件；涉及标签：" + tags);
            }
        }
        return null;
    }

    /**
     * 块树结构上限守卫（§5.7：块树深度 ≤ 3、OR 分支数 ≤ 8，防 UNION / IN 交嵌套 SQL 爆炸）。
     * 仅在存在跨行域 OR 块（需要块级布尔编译）时对整棵折叠树执行，超限拒绝并提示简化条件。
     *
     * @return null = 通过；非空 = 「20007:文案」拒绝串
     */
    private String validateBlockTree(List<ConditionGroupReqVO> tagFilter) {
        for (ConditionGroupReqVO group : tagFilter) {
            String violation = checkBlockDepthAndBranches(group, 1);
            if (violation != null) {
                return QueryEngineErrorCodeEnum.FORM_REJECTED_CROSS_DOMAIN_OR.error(violation);
            }
        }
        return null;
    }

    /**
     * 递归检查块树深度与 OR 分支数（顶层组为第 1 层）
     *
     * @return null = 通过；非空 = 超限文案
     */
    private String checkBlockDepthAndBranches(ConditionGroupReqVO group, int depth) {
        if (group == null) {
            return null;
        }
        if (depth > MAX_BLOCK_DEPTH) {
            return "条件嵌套层级超过上限（块树深度 ≤ " + MAX_BLOCK_DEPTH + "），请简化查询条件";
        }
        int memberCount = (group.getConditions() == null ? 0 : group.getConditions().size())
                + (group.getChildren() == null ? 0 : group.getChildren().size());
        if (group.getLogic() == ConditionLogicEnum.OR && memberCount > MAX_OR_BRANCHES) {
            return "OR 条件块分支数超过上限（≤ " + MAX_OR_BRANCHES + "），请简化查询条件";
        }
        if (group.getChildren() != null) {
            for (ConditionGroupReqVO child : group.getChildren()) {
                String violation = checkBlockDepthAndBranches(child, depth + 1);
                if (violation != null) {
                    return violation;
                }
            }
        }
        return null;
    }

    /**
     * 递归查找跨行域 OR 组（块内叶子同时含纯 EGO 与纯 TARGET 行域）
     *
     * @return 命中时返回「自车行标签/参与者行标签」定位串，否则 null
     */
    private String findCrossDomainOrTag(ConditionGroupReqVO group) {
        if (group == null) {
            return null;
        }
        if (group.getLogic() == ConditionLogicEnum.OR && isCrossDomainRowDomains(group)) {
            String egoTag = null;
            String targetTag = null;
            for (ConditionReqVO cond : collectConditions(group)) {
                EnumSet<TagScope> scopes = tagScopeRegistry.scopeOf(cond.getField());
                if (egoTag == null && scopes.equals(EnumSet.of(TagScope.EGO))) {
                    egoTag = cond.getField();
                }
                if (targetTag == null && scopes.equals(EnumSet.of(TagScope.TARGET))) {
                    targetTag = cond.getField();
                }
            }
            return (egoTag == null ? "" : egoTag) + "(自车行)/" + (targetTag == null ? "" : targetTag) + "(参与者行)";
        }
        if (group.getChildren() != null) {
            for (ConditionGroupReqVO child : group.getChildren()) {
                String tags = findCrossDomainOrTag(child);
                if (tags != null) {
                    return tags;
                }
            }
        }
        return null;
    }

    /**
     * OR 组块内叶子是否跨行域：同时含纯 EGO（scene_tags 单列）与纯 TARGET（extra_tags 单列）叶子。
     * 多范围（EGO+TARGET）tagCode 自身两列 OR 兼容两行域，不算跨行域；未知 / 纯 FRAME 叶子行域不明，不触发。
     */
    private boolean isCrossDomainRowDomains(ConditionGroupReqVO group) {
        boolean hasEgo = false;
        boolean hasTarget = false;
        for (ConditionReqVO cond : collectConditions(group)) {
            EnumSet<TagScope> scopes = tagScopeRegistry.scopeOf(cond.getField());
            hasEgo |= scopes.equals(EnumSet.of(TagScope.EGO));
            hasTarget |= scopes.equals(EnumSet.of(TagScope.TARGET));
        }
        return hasEgo && hasTarget;
    }

    /**
     * 条件子树是否可整体作为行级谓词渲染进单扫描子查询（块级布尔编译，§5.2）
     * <p>
     * 判定规则：叶子条件恒可渲染；AND 组 → 全部子组可渲染；OR 组 → 全部子组可渲染
     * 且块内叶子行域一致（非跨行域）。不可渲染的子树必含跨行域 OR（唯一不可渲染源），
     * 由块级编译器拆为独立 UNION / IN 交因子，不得混入单扫描子查询。
     * <p>
     * package-private：供 {@link TaggingQueryBuilder} 编译时分区判定（同包内协作）。
     */
    boolean isRowLevelRenderable(ConditionGroupReqVO group) {
        if (group == null) {
            return true;
        }
        if (group.getLogic() == ConditionLogicEnum.OR && isCrossDomainRowDomains(group)) {
            return false;
        }
        if (group.getChildren() != null) {
            for (ConditionGroupReqVO child : group.getChildren()) {
                if (!isRowLevelRenderable(child)) {
                    return false;
                }
            }
        }
        return true;
    }

    /**
     * 归一化（2.2 第一步）：顶层 AND → 每个 conditions 元素、每个 children 子组各为一个分支；
     * children 中 AND 子组递归展开；顶层 OR → 整棵树视为单个分支
     */
    private List<ConditionGroupReqVO> normalize(ConditionGroupReqVO group) {
        List<ConditionGroupReqVO> branches = new ArrayList<>();
        if (group == null) {
            return branches;
        }
        ConditionLogicEnum logic = group.getLogic() != null ? group.getLogic() : ConditionLogicEnum.AND;
        if (logic == ConditionLogicEnum.OR) {
            branches.add(group);
            return branches;
        }
        if (group.getConditions() != null) {
            for (ConditionReqVO cond : group.getConditions()) {
                branches.add(ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(cond), List.of()));
            }
        }
        if (group.getChildren() != null) {
            for (ConditionGroupReqVO child : group.getChildren()) {
                ConditionLogicEnum childLogic = child.getLogic() != null ? child.getLogic() : ConditionLogicEnum.AND;
                if (childLogic == ConditionLogicEnum.AND) {
                    branches.addAll(normalize(child));
                } else {
                    branches.add(child);
                }
            }
        }
        return branches;
    }

    /**
     * 分支范围 = 分支内全部叶子 scopeOf 并集
     */
    private EnumSet<TagScope> branchScopes(ConditionGroupReqVO branch) {
        EnumSet<TagScope> scopes = EnumSet.noneOf(TagScope.class);
        for (ConditionReqVO cond : collectConditions(branch)) {
            scopes.addAll(tagScopeRegistry.scopeOf(cond.getField()));
        }
        return scopes;
    }

    /**
     * 分支内是否存在 TARGET/FRAME 范围的否定（NOT_IN）叶子（2.7 问题② → 集合差）
     */
    private boolean containsNegTargetFrame(ConditionGroupReqVO branch) {
        for (ConditionReqVO cond : collectConditions(branch)) {
            if (cond.getOperator() == ConditionOperatorEnum.NOT_IN && isTargetFrameScope(cond.getField())) {
                return true;
            }
        }
        return false;
    }

    /**
     * 剔除分支内 TARGET/FRAME 范围的 NOT_IN 叶子（走集合差），其余叶子保留为阶段 SQL 条件
     * <p>
     * 「A AND NOT B」语义：A（含 EGO 条件 / EGO 否定）仍须在阶段 SQL 行级求值，
     * 只有 B（TARGET/FRAME 否定）经 Java 侧集合差收敛。分支为纯 AND 语义（OR 组内的
     * TARGET/FRAME 否定已被 20004 拦截），剔除后重建 AND 组不改变语义。
     *
     * @return 剔除后的分支；无剩余叶子时 null（该分支不进阶段 SQL）
     */
    private ConditionGroupReqVO stripNegTargetFrameLeaves(ConditionGroupReqVO branch) {
        List<ConditionReqVO> kept = new ArrayList<>();
        if (branch.getConditions() != null) {
            for (ConditionReqVO cond : branch.getConditions()) {
                if (cond.getOperator() == ConditionOperatorEnum.NOT_IN && isTargetFrameScope(cond.getField())) {
                    continue;
                }
                kept.add(cond);
            }
        }
        List<ConditionGroupReqVO> keptChildren = new ArrayList<>();
        if (branch.getChildren() != null) {
            for (ConditionGroupReqVO child : branch.getChildren()) {
                ConditionGroupReqVO stripped = stripNegTargetFrameLeaves(child);
                if (stripped != null) {
                    keptChildren.add(stripped);
                }
            }
        }
        if (kept.isEmpty() && keptChildren.isEmpty()) {
            return null;
        }
        // 保留原组 logic：frame 按组查询时组内结构（含 OR 子组）必须原样保留，
        // 否则 OR 子组被改写为 AND 将改变查询语义；归一化分支为纯 AND 不受影响
        ConditionLogicEnum logic = branch.getLogic() != null ? branch.getLogic() : ConditionLogicEnum.AND;
        return ConditionGroupReqVO.of(logic, kept, keptChildren);
    }

    /**
     * 分组内是否存在 FRAME 范围叶子（2.10）：frame 阶段2 只查询含 FRAME 条件的分组，
     * 纯 EGO/TARGET 分组已在阶段1（clip 表）求值，无需也不应在 frame 表重复求值
     */
    private boolean containsFrameScope(ConditionGroupReqVO group) {
        for (ConditionReqVO cond : collectConditions(group)) {
            if (tagScopeRegistry.scopeOf(cond.getField()).contains(TagScope.FRAME)) {
                return true;
            }
        }
        return false;
    }

    /**
     * 递归收集条件树全部叶子（深度优先）
     */
    private List<ConditionReqVO> collectConditions(ConditionGroupReqVO group) {
        List<ConditionReqVO> leafs = new ArrayList<>();
        if (group == null) {
            return leafs;
        }
        if (group.getConditions() != null) {
            leafs.addAll(group.getConditions());
        }
        if (group.getChildren() != null) {
            for (ConditionGroupReqVO child : group.getChildren()) {
                leafs.addAll(collectConditions(child));
            }
        }
        return leafs;
    }

    /**
     * 递归查找 OR 组内的 TARGET/FRAME 否定（20004 判定）
     *
     * @return 命中时返回首个涉及的 tagCode，否则 null
     */
    private String findOrNegationTag(ConditionGroupReqVO group) {
        if (group == null) {
            return null;
        }
        if (group.getLogic() == ConditionLogicEnum.OR) {
            for (ConditionReqVO cond : collectConditions(group)) {
                if (cond.getOperator() == ConditionOperatorEnum.NOT_IN && isTargetFrameScope(cond.getField())) {
                    return cond.getField();
                }
            }
            return null;
        }
        if (group.getChildren() != null) {
            for (ConditionGroupReqVO child : group.getChildren()) {
                String tag = findOrNegationTag(child);
                if (tag != null) {
                    return tag;
                }
            }
        }
        return null;
    }

    /**
     * 2.4 保守 target_id 谓词规则：
     * <ul>
     *   <li>未知或多范围 tagCode → NONE（无法判定维度）</li>
     *   <li>无纯 TARGET 叶子 → IS_NULL（只需 ego 行）</li>
     *   <li>有纯 TARGET 叶子且条件树含 OR 组 → NONE（避免漏掉只满足 EGO 侧的 clip）</li>
     *   <li>有纯 TARGET 叶子且全 AND → IS_NOT_NULL（前缀裁剪）</li>
     * </ul>
     */
    private TargetIdPredicate resolveTargetIdPredicate(List<ConditionGroupReqVO> branches,
                                                       Set<String> unknownTags,
                                                       Set<String> multiScopeTags,
                                                       ConditionGroupReqVO tagFilter) {
        // 谓词裁剪开关关闭（回滚）→ 一律不加
        if (!tagScopeProperties.isTargetIdPredicateEnabled()) {
            return TargetIdPredicate.NONE;
        }
        if (!unknownTags.isEmpty() || !multiScopeTags.isEmpty()) {
            return TargetIdPredicate.NONE;
        }
        boolean hasPureTargetLeaf = false;
        for (ConditionGroupReqVO branch : branches) {
            for (ConditionReqVO cond : collectConditions(branch)) {
                if (tagScopeRegistry.scopeOf(cond.getField()).equals(EnumSet.of(TagScope.TARGET))) {
                    hasPureTargetLeaf = true;
                    break;
                }
            }
        }
        if (!hasPureTargetLeaf) {
            return TargetIdPredicate.IS_NULL;
        }
        if (containsOrGroup(tagFilter)) {
            return TargetIdPredicate.NONE;
        }
        return TargetIdPredicate.IS_NOT_NULL;
    }

    /**
     * 条件树中是否含 logic=OR 组（含顶层）
     */
    private boolean containsOrGroup(ConditionGroupReqVO group) {
        if (group == null) {
            return false;
        }
        if (group.getLogic() == ConditionLogicEnum.OR) {
            return true;
        }
        if (group.getChildren() != null) {
            for (ConditionGroupReqVO child : group.getChildren()) {
                if (containsOrGroup(child)) {
                    return true;
                }
            }
        }
        return false;
    }

    private boolean isTargetFrameScope(String field) {
        EnumSet<TagScope> scopes = tagScopeRegistry.scopeOf(field);
        return scopes.contains(TagScope.TARGET) || scopes.contains(TagScope.FRAME);
    }

    private TagQueryForm rejected(String code, String reason) {
        return new TagQueryForm(QueryForm.FRAME_DRIVEN, List.of(), List.of(), List.of(),
                TargetIdPredicate.NONE, List.of(), List.of(), List.of(), code, reason);
    }

    /**
     * 形态判定结果（设计文档 4.1）
     *
     * @param form               A / B / C
     * @param nonFrameBranches   形态 A/B 的 clip 表条件（已剔除否定分支）
     * @param allBranches        形态 B 阶段2 / 形态 C 的 frame 表条件（已剔除否定分支，扁平）
     * @param negTargetFrame     TARGET/FRAME 范围的否定分支（走 2.7 集合差）
     * @param targetIdPredicate  IS_NULL / IS_NOT_NULL / NONE
     * @param unknownTagCodes    未登记（去重保序）
     * @param multiScopeTagCodes 多范围（去重保序）
     * @param frameGroups        frame 阶段2 按组查询分组（2.10）：保留原始分组边界、已剔除否定叶子；
     *                          同组条件同查询组合，组间分别查询后按 clip_id 求交
     * @param rejectCode         非空表示命中 2.9 不支持形态：20004 / 20005
     * @param rejectReason       拒绝原因
     */
    public record TagQueryForm(
            QueryForm form,
            List<ConditionGroupReqVO> nonFrameBranches,
            List<ConditionGroupReqVO> allBranches,
            List<ConditionGroupReqVO> negTargetFrame,
            TargetIdPredicate targetIdPredicate,
            List<String> unknownTagCodes,
            List<String> multiScopeTagCodes,
            List<ConditionGroupReqVO> frameGroups,
            String rejectCode,
            String rejectReason
    ) {
    }

    /**
     * 行域分组（统一宽表查询用，见 {@link #splitByRowDomain(List)}）
     *
     * @param targetIdPredicate 该组下发时的 target_id 谓词：IS_NULL 自车行 / IS_NOT_NULL 参与者行 / NONE 不限行
     * @param group             原始条件分组（内部 AND/OR 结构原样保留，各叶子按自身范围渲染
     *                          scene_tags / extra_tags / frame_tags 列，组内行级 AND 即同行共现）
     */
    public record RowDomainGroup(
            TargetIdPredicate targetIdPredicate,
            ConditionGroupReqVO group
    ) {
    }

    /**
     * 执行形态（2.2）
     */
    public enum QueryForm {
        // 形态 A：条件全部落在 clip 维度，只查 clip 表
        CLIP_ONLY,
        // 形态 B：阶段1 查 clip 表定位命中片段，阶段2 下钻 frame 表补帧级条件
        CLIP_THEN_FRAME,
        // 形态 C：frame 表全能表单表求值，再反向聚合出命中片段
        FRAME_DRIVEN
    }

    /**
     * clip 表 target_id 谓词（2.4）
     */
    public enum TargetIdPredicate {
        // 只匹配自车行（target_id IS NULL）
        IS_NULL("IS NULL"),
        // 只匹配参与者行（target_id IS NOT NULL）
        IS_NOT_NULL("IS NOT NULL"),
        // 不限行，自车行与参与者行都匹配
        NONE(null);

        private final String sql;

        TargetIdPredicate(String sql) {
            this.sql = sql;
        }

        public String sql() {
            return sql;
        }
    }
}

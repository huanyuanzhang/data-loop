package com.deepway.adc.datamini.service.adapter.tagging;

import com.deepway.adc.datamini.controller.vo.clip.ConditionGroupReqVO;
import com.deepway.adc.datamini.enums.ConditionLogicEnum;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.List;

/**
 * 顶层 tagFilter 左结合折叠器（tag-filter-or-combine-design.md §4.2）
 * <p>
 * 协议：{@link ConditionGroupReqVO#getJoiner()} 表示「该组与前一个累积块之间的连接词」，
 * 缺省 AND；组内 {@code logic} 语义不变（组内 conditions/children 间连接）。
 * 折叠把顶层左结合序列（如 A → B(OR) → C(AND) ≡ (A OR B) AND C）转换为现有递归树
 * 可表达的形态：根为 AND 时拍平脊柱为「组间 AND 因子列表」，根为 OR 时输出单组整体下发
 * （如 A → B(OR) → C(OR) ≡ (A OR B) OR C → 单个 OR 复合组）。
 * <ul>
 *   <li>折叠期使用内部 {@link Node} 模型（Leaf/And/Or），避免「fold 造出的合成组」与
 *       「用户原始组」混淆，转换完成即丢弃；</li>
 *   <li>同 logic 并入时按结合律拍平，防止深层嵌套（OR(OR(a,b),c) → Or[a,b,c]）；</li>
 *   <li>无任一 joiner=OR 时原样返回入参（同一性保证），组间纯 AND 与现状逐字节一致，向后兼容；</li>
 *   <li>折叠不改变任何组内结构（conditions/children 原样保留，叶子组以原实例下发）。</li>
 * </ul>
 */
@Component
public class TagFilterFolder {

    /**
     * 协议校验：joiner 仅顶层组合法，嵌套子组（children 内任意层级）出现即拒绝（§4.2 约束）
     * <p>
     * 供引擎预检 / adapter 双侧调用：adapter 错误会被 QueryExecutor 归一化为
     * source_unavailable 丢失语义，因此拒绝文案必须经引擎预检通道下发。
     *
     * @return null = 合法；非空 = 拒绝文案（调用方以 20007 前缀下发错误串）
     */
    public String validateProtocol(List<ConditionGroupReqVO> tagFilter) {
        if (tagFilter == null) {
            return null;
        }
        for (int i = 0; i < tagFilter.size(); i++) {
            ConditionGroupReqVO group = tagFilter.get(i);
            if (group == null) {
                continue;
            }
            String nestedJoiner = findNestedJoiner(group);
            if (nestedJoiner != null) {
                return "joiner 仅顶层组有效，嵌套子组不允许设置（第 " + (i + 1) + " 组内检测到 joiner=" + nestedJoiner + "）";
            }
        }
        return null;
    }

    /**
     * 左结合折叠（§4.2）：对 joiner 序列逐个折叠，acc 与下一组按该组 joiner 组合
     *
     * @param tagFilter 顶层分组列表（可为 null）
     * @return 折叠后的分组列表：无 OR joiner 时原样返回（同一性保证）；
     *         根为 AND → 拍平脊柱为组间 AND 因子列表；根为 OR → 单元素列表（OR 复合组整体下发）
     */
    public List<ConditionGroupReqVO> fold(List<ConditionGroupReqVO> tagFilter) {
        if (tagFilter == null || tagFilter.size() <= 1) {
            return tagFilter;
        }
        // 第 0 组 joiner 忽略（无前序累积块可连接）；仅 i≥1 的 OR joiner 触发折叠
        boolean hasOrJoiner = false;
        for (int i = 1; i < tagFilter.size(); i++) {
            ConditionGroupReqVO group = tagFilter.get(i);
            if (group != null && group.getJoiner() == ConditionLogicEnum.OR) {
                hasOrJoiner = true;
                break;
            }
        }
        if (!hasOrJoiner) {
            return tagFilter;
        }
        Node acc = new Leaf(tagFilter.get(0));
        for (int i = 1; i < tagFilter.size(); i++) {
            ConditionGroupReqVO group = tagFilter.get(i);
            if (group == null) {
                continue;
            }
            acc = combine(group.getJoiner() == ConditionLogicEnum.OR, acc, new Leaf(group));
        }
        if (acc instanceof AndNode andNode) {
            return toGroups(andNode.factors()); // 顶层 AND → 拍平脊柱为组间 AND 因子列表
        }
        return List.of(toGroup(acc));           // 顶层 OR（如 A AND B OR C）→ 单组整体下发
    }

    /**
     * 同 logic 并入 + 结合律拍平（§4.2 combine）：OR 并入 Or 复合、AND 并入 And 复合，否则新建复合
     */
    private Node combine(boolean orJoiner, Node acc, Node right) {
        if (orJoiner) {
            if (acc instanceof OrNode orNode) {
                List<Node> operands = new ArrayList<>(orNode.operands());
                operands.add(right);
                return new OrNode(operands);
            }
            return new OrNode(List.of(acc, right));
        }
        if (acc instanceof AndNode andNode) {
            List<Node> factors = new ArrayList<>(andNode.factors());
            factors.add(right);
            return new AndNode(factors);
        }
        return new AndNode(List.of(acc, right));
    }

    /**
     * Node → ConditionGroupReqVO（§4.2 toGroup）：
     * Leaf → 用户原始组原样下发；Or/And 复合 → conditions 为空、children 承载操作数
     */
    private ConditionGroupReqVO toGroup(Node node) {
        if (node instanceof Leaf leaf) {
            return leaf.group();
        }
        if (node instanceof OrNode orNode) {
            return ConditionGroupReqVO.of(ConditionLogicEnum.OR, List.of(), toGroups(orNode.operands()));
        }
        AndNode andNode = (AndNode) node;
        return ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(), toGroups(andNode.factors()));
    }

    private List<ConditionGroupReqVO> toGroups(List<Node> nodes) {
        List<ConditionGroupReqVO> groups = new ArrayList<>(nodes.size());
        for (Node node : nodes) {
            groups.add(toGroup(node));
        }
        return List.copyOf(groups);
    }

    /**
     * 递归查找嵌套子组内的 joiner（协议只允许顶层设置）
     *
     * @return 命中时返回 joiner 名称（AND / OR），否则 null
     */
    private String findNestedJoiner(ConditionGroupReqVO group) {
        if (group.getChildren() == null) {
            return null;
        }
        for (ConditionGroupReqVO child : group.getChildren()) {
            if (child == null) {
                continue;
            }
            if (child.getJoiner() != null) {
                return child.getJoiner().name();
            }
            String nested = findNestedJoiner(child);
            if (nested != null) {
                return nested;
            }
        }
        return null;
    }

    /**
     * 折叠期内部模型（转换完成即丢弃，不进协议层）：
     * Leaf = 用户原始组；And/Or = fold 造的复合（conditions 为空、children 承载成员）
     */
    private sealed interface Node permits Leaf, AndNode, OrNode {
    }

    private record Leaf(ConditionGroupReqVO group) implements Node {
    }

    private record AndNode(List<Node> factors) implements Node {
    }

    private record OrNode(List<Node> operands) implements Node {
    }
}

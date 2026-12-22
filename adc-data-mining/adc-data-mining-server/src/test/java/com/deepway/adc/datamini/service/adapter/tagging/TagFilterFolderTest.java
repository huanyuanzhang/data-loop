package com.deepway.adc.datamini.service.adapter.tagging;

import com.deepway.adc.datamini.controller.vo.clip.ConditionGroupReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ConditionReqVO;
import com.deepway.adc.datamini.enums.ConditionLogicEnum;
import com.deepway.adc.datamini.enums.ConditionOperatorEnum;
import com.deepway.adc.datamini.enums.ConditionValueTypeEnum;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 顶层 tagFilter 左结合折叠器回归（tag-filter-or-combine-design.md §4.2 / §7.3）：
 * AND 串同一性（向后兼容）、OR 折叠为复合组、混合序列左结合、顶层 OR 整体下发、
 * 首组 joiner 忽略、嵌套 joiner 协议拒绝、折叠不改变组内结构（叶子组原实例下发）。
 */
class TagFilterFolderTest {

    private final TagFilterFolder folder = new TagFilterFolder();

    // ==================== fold ====================

    @Test
    void fold_andChainWithoutOrJoinerReturnsSameList() {
        List<ConditionGroupReqVO> tagFilter = List.of(group("a"), group("b"), group("c"));

        // 无任一 joiner=OR → 原样返回（同一性保证，组间纯 AND 与现状逐字节一致）
        assertSame(tagFilter, folder.fold(tagFilter));
    }

    @Test
    void fold_nullAndSingletonPassThrough() {
        List<ConditionGroupReqVO> single = List.of(group("a"));

        assertNull(folder.fold(null));
        assertSame(single, folder.fold(single));
    }

    @Test
    void fold_ignoresJoinerOnFirstGroup() {
        // 第 0 组无前序累积块可连接，joiner=OR 被忽略 → 序列仍无有效 OR → 原样返回
        ConditionGroupReqVO first = group("a");
        first.setJoiner(ConditionLogicEnum.OR);
        List<ConditionGroupReqVO> tagFilter = List.of(first, group("b"));

        assertSame(tagFilter, folder.fold(tagFilter));
    }

    @Test
    void fold_orJoinerProducesSingleOrCompositeWithOriginalLeaves() {
        ConditionGroupReqVO a = group("a");
        ConditionGroupReqVO b = group("b");

        List<ConditionGroupReqVO> folded = folder.fold(List.of(a, withJoiner(b, ConditionLogicEnum.OR)));

        assertEquals(1, folded.size());
        ConditionGroupReqVO composite = folded.get(0);
        assertEquals(ConditionLogicEnum.OR, composite.getLogic());
        assertTrue(composite.getConditions().isEmpty());
        assertEquals(2, composite.getChildren().size());
        // 折叠不改变组内结构：叶子组以原实例下发
        assertSame(a, composite.getChildren().get(0));
        assertSame(b, composite.getChildren().get(1));
    }

    @Test
    void fold_mixedSequenceFoldsToLeftAssociativeTree() {
        // A → B(OR) → C(AND) ≡ (A OR B) AND C → 根 AND 拍平脊柱为组间 AND 因子列表 [OR(A,B), C]
        ConditionGroupReqVO a = group("a");
        ConditionGroupReqVO b = group("b");
        ConditionGroupReqVO c = group("c");

        List<ConditionGroupReqVO> folded = folder.fold(
                List.of(a, withJoiner(b, ConditionLogicEnum.OR), withJoiner(c, ConditionLogicEnum.AND)));

        assertEquals(2, folded.size());
        ConditionGroupReqVO orComposite = folded.get(0);
        assertEquals(ConditionLogicEnum.OR, orComposite.getLogic());
        assertSame(a, orComposite.getChildren().get(0));
        assertSame(b, orComposite.getChildren().get(1));
        assertSame(c, folded.get(1));
    }

    @Test
    void fold_toplevelOrWinsOverEarlierAnd() {
        // A → B(AND) → C(OR) ≡ (A AND B) OR C → 单 OR 复合组整体下发，AND 脊柱保留为子组
        ConditionGroupReqVO a = group("a");
        ConditionGroupReqVO b = group("b");
        ConditionGroupReqVO c = group("c");

        List<ConditionGroupReqVO> folded = folder.fold(
                List.of(a, withJoiner(b, ConditionLogicEnum.AND), withJoiner(c, ConditionLogicEnum.OR)));

        assertEquals(1, folded.size());
        ConditionGroupReqVO composite = folded.get(0);
        assertEquals(ConditionLogicEnum.OR, composite.getLogic());
        assertEquals(2, composite.getChildren().size());
        ConditionGroupReqVO andSpine = composite.getChildren().get(0);
        assertEquals(ConditionLogicEnum.AND, andSpine.getLogic());
        assertSame(a, andSpine.getChildren().get(0));
        assertSame(b, andSpine.getChildren().get(1));
        assertSame(c, composite.getChildren().get(1));
    }

    @Test
    void fold_flattensAdjacentOrJoinersByAssociativity() {
        // A → B(OR) → C(OR) ≡ (A OR B) OR C → 单 OR 复合组平铺 3 个操作数（防深层嵌套）
        ConditionGroupReqVO a = group("a");
        ConditionGroupReqVO b = group("b");
        ConditionGroupReqVO c = group("c");

        List<ConditionGroupReqVO> folded = folder.fold(
                List.of(a, withJoiner(b, ConditionLogicEnum.OR), withJoiner(c, ConditionLogicEnum.OR)));

        assertEquals(1, folded.size());
        ConditionGroupReqVO composite = folded.get(0);
        assertEquals(ConditionLogicEnum.OR, composite.getLogic());
        assertEquals(3, composite.getChildren().size());
        assertSame(a, composite.getChildren().get(0));
        assertSame(b, composite.getChildren().get(1));
        assertSame(c, composite.getChildren().get(2));
    }

    // ==================== validateProtocol ====================

    @Test
    void validateProtocol_acceptsTopLevelJoiner() {
        assertNull(folder.validateProtocol(
                List.of(group("a"), withJoiner(group("b"), ConditionLogicEnum.OR))));
    }

    @Test
    void validateProtocol_acceptsNullFilter() {
        assertNull(folder.validateProtocol(null));
    }

    @Test
    void validateProtocol_rejectsNestedJoiner() {
        ConditionGroupReqVO parent = ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(),
                List.of(withJoiner(group("child"), ConditionLogicEnum.OR)));

        String reject = folder.validateProtocol(List.of(parent));

        assertTrue(reject != null && reject.contains("joiner"), reject);
    }

    @Test
    void validateProtocol_rejectsDeeplyNestedJoiner() {
        ConditionGroupReqVO grand = ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(),
                List.of(ConditionGroupReqVO.of(ConditionLogicEnum.AND, List.of(),
                        List.of(withJoiner(group("leaf"), ConditionLogicEnum.OR)))));

        assertTrue(folder.validateProtocol(List.of(grand)) != null);
    }

    // ==================== 辅助 ====================

    private static ConditionGroupReqVO group(String field) {
        return ConditionGroupReqVO.of(ConditionLogicEnum.AND,
                List.of(leaf(field, ConditionOperatorEnum.EQ, ConditionValueTypeEnum.STRING, "v")), List.of());
    }

    private static ConditionGroupReqVO withJoiner(ConditionGroupReqVO group, ConditionLogicEnum joiner) {
        group.setJoiner(joiner);
        return group;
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
}

package com.deepway.adc.datamini.controller.vo.clip;

import com.deepway.adc.datamini.enums.ConditionLogicEnum;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;
import java.util.List;

/**
 * Tag 条件逻辑组，支持嵌套
 */
@Schema(description = "Tag 条件逻辑组")
@Data
@NoArgsConstructor
@AllArgsConstructor
public class ConditionGroupReqVO implements Serializable {

    @Schema(description = "逻辑运算符（AND / OR）")
    private ConditionLogicEnum logic;

    @Schema(description = "条件叶子节点列表")
    private List<ConditionReqVO> conditions;

    @Schema(description = "子条件组列表（嵌套）")
    private List<ConditionGroupReqVO> children;

    @Schema(description = """
            与前一个累积块之间的连接词（仅顶层组有效，缺省 AND；嵌套子组不允许设置）。
            顶层 tagFilter 按左结合折叠：A(缺省)、B(joiner=OR)、C(joiner=AND) 等价于 (A OR B) AND C；
            A、B、C(joiner=OR) 等价于 (A AND B) OR C（顶层 OR）。组内 logic 语义不变（组内 conditions/children 间连接）""")
    private ConditionLogicEnum joiner;

    /**
     * 便捷工厂方法 — 兼容原 record 三参构造
     */
    public static ConditionGroupReqVO of(ConditionLogicEnum logic, List<ConditionReqVO> conditions, List<ConditionGroupReqVO> children) {
        ConditionGroupReqVO g = new ConditionGroupReqVO();
        g.setLogic(logic);
        g.setConditions(conditions);
        g.setChildren(children);
        return g;
    }
}

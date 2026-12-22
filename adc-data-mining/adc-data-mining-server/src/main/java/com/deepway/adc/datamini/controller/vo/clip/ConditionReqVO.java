package com.deepway.adc.datamini.controller.vo.clip;

import com.deepway.adc.datamini.enums.ConditionOperatorEnum;
import com.deepway.adc.datamini.enums.ConditionValueTypeEnum;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.io.Serializable;

/**
 * 单条件叶子节点
 */
@Data
@Schema(description = "单条件叶子节点")
public class ConditionReqVO implements Serializable {

    @Schema(description = "标签的父级类别编码", example = "cate_ego")
    private String categoryCode;

    @Schema(description = "标签全路径", example = "cate_ego.cate_ego_basic_status.tag_ego_speed")
    private String tagPath;

    @Schema(description = "查询字段名", example = "speed")
    private String field;

    @Schema(description = "条件操作符，语义见 ConditionOperatorEnum", example = "IN_ALL")
    private ConditionOperatorEnum operator;

    @Schema(description = """
            条件值。数值区间（operator=BETWEEN 且 valueType=INT/NUMBER）必须作为单个叶子条件下发，
            禁止拆成 GT 与 LT 两条独立叶子（跨行域组求交时会误召）。
            双边区间统一传边界对象：{"min":1,"max":10,"minInclusive":true,"maxInclusive":false}
            （min/max 必须同时为有限 JSON number，数字串拒绝；开闭属性缺省 true，仅接受 JSON boolean）；
            [min,max] 数组为向后兼容别名（等价双闭）；单边区间用 GTE/GT/LTE/LT 传标量值
            （比较类算子传边界对象会被拒绝）""",
            example = "{\"min\":1,\"max\":10,\"minInclusive\":true,\"maxInclusive\":false}")
    private Object value;

    @Schema(description = "条件值类型")
    private ConditionValueTypeEnum valueType;
}

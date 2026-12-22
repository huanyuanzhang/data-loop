package com.deepway.adc.datamini.dal.mapper.tag.dto;

import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.NoArgsConstructor;

/**
 * 标签汇总段行（完整分组键）— 继承 {@link TagSegmentRow} 的 FRAME / CLIP / UNIVERSE 行结构，
 * 额外携带 {@code target_id} 与分组展示元数据。
 * <p>
 * 继承使既有切段 / 帧号映射 / 时间归一化算法可直接复用；展示元数据取自 {@code infra_tag_result} 自身，
 * 不再依赖数仓分组统计表。
 */
@Data
@EqualsAndHashCode(callSuper = true)
@NoArgsConstructor
public class TagSegmentFullGroupRow extends TagSegmentRow {

    /** 目标物标识：完整分组键维度；clip 级无目标标签为 null（UNIVERSE 行为 null） */
    private String targetId;

    /** 标签名称（作为分组展示元数据；UNIVERSE 行为 null） */
    private String tagName;

    /** 标签值类型（NUMBER / BOOL / JSON 不展示值；UNIVERSE 行为 null） */
    private String valueType;
}

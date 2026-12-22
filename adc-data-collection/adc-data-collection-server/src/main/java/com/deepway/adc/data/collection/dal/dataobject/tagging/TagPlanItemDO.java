package com.deepway.adc.data.collection.dal.dataobject.tagging;

import com.baomidou.mybatisplus.annotation.KeySequence;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.data.collection.api.tagging.dto.TagCategoryNodeDTO;
import com.deepway.adc.data.collection.framework.mybatis.typehandler.PostgresJsonbCategoryPathTypeHandler;
import com.deepway.adc.framework.mybatis.core.dataobject.BaseDO;
import com.deepway.adc.framework.tenant.core.aop.TenantIgnore;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.ToString;

import java.util.List;

/**
 * 计划标签明细 DO，对应 {@code dc_tag_plan_item}。
 *
 * <p>一行等于打标台面板上一个可点击按钮，粒度 (plan_id, tag_code, tag_value)；
 * 属关联行，删除置 deleted=1，重新添加时复活原行。</p>
 */
@TableName(value = "dc_tag_plan_item", autoResultMap = true)
@KeySequence("dc_tag_plan_item_seq")
@TenantIgnore
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class TagPlanItemDO extends BaseDO {

    /** 明细ID，由 dc_tag_plan_item_seq 生成。 */
    @TableId
    private Long id;
    /** 所属打标计划ID，关联 dc_tag_plan.id。 */
    private Long planId;
    /** 标签定义编码，关联 infra_tag_definition.tag_code。 */
    private String tagCode;
    /** 标签定义名称快照，用作面板分组标题。 */
    private String tagName;
    /** 标签所属目录编码快照，用于面板按目录二级分组。 */
    private String categoryCode;
    /** 标签所属目录链快照，从根到叶子 [{categoryCode, categoryName}]，面板据此还原多级目录树。 */
    @TableField(typeHandler = PostgresJsonbCategoryPathTypeHandler.class)
    private List<TagCategoryNodeDTO> categoryPath;
    /** 标签值类型快照：ENUM / BOOL。 */
    private String valueType;
    /** 标签值，ENUM 为枚举名称，BOOL 为 true / false。 */
    private String tagValue;
    /** 面板内按钮排序号，运营勾选顺序。 */
    private Integer sortOrder;
}

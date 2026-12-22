package com.deepway.adc.datamini.dal.dataobject.tag;

import com.baomidou.mybatisplus.annotation.FieldStrategy;
import com.baomidou.mybatisplus.annotation.KeySequence;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.framework.mybatis.core.dataobject.BaseDO;
import com.deepway.adc.framework.tenant.core.aop.TenantIgnore;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.ToString;

/**
 * 当前发布标签目录 DO，对应 {@code infra_tag_category} 表。
 *
 * <p>该表不保存草稿和历史目录，审核通过时由版本差异增量维护。</p>
 */
@TableName("infra_tag_category")
@KeySequence("infra_tag_category_seq")
@TenantIgnore
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class TagCategoryDO extends BaseDO {

    /** 根目录使用的固定父目录编码。 */
    public static final String ROOT_PARENT_CATEGORY_CODE = "";

    /** PostgreSQL 主键由目录序列生成，仅用于发布表内部持久化。 */
    @TableId
    private Long id;
    private String parentCategoryCode;
    private String categoryCode;
    private String categoryName;
    private Integer level;
    private String categoryPath;
    private Integer sortOrder;
    /** 允许发布增量将已有说明清空。 */
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String description;
    private Integer status;
}

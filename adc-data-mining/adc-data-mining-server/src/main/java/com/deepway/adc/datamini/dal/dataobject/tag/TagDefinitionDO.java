package com.deepway.adc.datamini.dal.dataobject.tag;

import com.baomidou.mybatisplus.annotation.FieldStrategy;
import com.baomidou.mybatisplus.annotation.KeySequence;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.framework.mybatis.core.dataobject.BaseDO;
import com.deepway.adc.datamini.dal.typehandler.PostgreSqlJsonbTypeHandler;
import com.deepway.adc.framework.tenant.core.aop.TenantIgnore;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.ToString;
import org.apache.ibatis.type.JdbcType;

/**
 * 当前发布标签定义 DO，对应 {@code infra_tag_definition} 表。
 *
 * <p>该表仅服务在线查询和打标校验，草稿定义保存在版本快照中。</p>
 */
@TableName(value = "infra_tag_definition", autoResultMap = true)
@KeySequence("infra_tag_definition_seq")
@TenantIgnore
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class TagDefinitionDO extends BaseDO {

    /** PostgreSQL 主键由标签定义序列生成，仅用于发布表内部持久化。 */
    @TableId
    private Long id;
    private String tagCode;
    private String tagName;
    private String categoryCode;
    private String tagPath;
    private String valueType;
    /** 标签值配置 JSON，写入 PostgreSQL 时按 JSONB 参数绑定。 */
    @TableField(jdbcType = JdbcType.OTHER, typeHandler = PostgreSqlJsonbTypeHandler.class,
            updateStrategy = FieldStrategy.ALWAYS)
    private String valueConfig;
    /** 允许发布增量将已有单位清空。 */
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String valueUnit;
    /** 允许发布增量将已有说明清空。 */
    @TableField(updateStrategy = FieldStrategy.ALWAYS)
    private String description;
    private Integer status;
}

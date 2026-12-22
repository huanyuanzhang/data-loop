package com.deepway.adc.datamini.dal.dataobject.tag;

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

import java.time.LocalDateTime;

/**
 * 标签树版本 DO，对应 {@code infra_tag_tree_version} 表。
 *
 * <p>草稿以基线快照加净变更保存，提交审核时压缩为不可变的完整 JSON 快照。</p>
 */
@TableName(value = "infra_tag_tree_version", autoResultMap = true)
@KeySequence("infra_tag_tree_version_seq")
@TenantIgnore
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class TagTreeVersionDO extends BaseDO {

    /** PostgreSQL 主键由标签树版本序列生成。 */
    @TableId
    private Long id;
    private String versionCode;
    private String versionName;
    private Integer status;
    private String rejectReason;
    private String reviewer;
    private LocalDateTime reviewTime;
    /** 是否为当前上线版本：1 是，0 否。 */
    private Integer isActive;
    private String description;
    /** 草稿基线或已提交版本的完整标签树 JSON。 */
    @TableField(jdbcType = JdbcType.OTHER, typeHandler = PostgreSqlJsonbTypeHandler.class)
    private String snapshotData;
    /** 草稿净变更和相对当前上线版本的结构化差异 JSON。 */
    @TableField(jdbcType = JdbcType.OTHER, typeHandler = PostgreSqlJsonbTypeHandler.class)
    private String diffData;
    private LocalDateTime publishedTime;
}

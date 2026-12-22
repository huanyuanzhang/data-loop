package com.deepway.adc.datamini.dal.dataobject.tag;

import com.baomidou.mybatisplus.annotation.KeySequence;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.framework.mybatis.core.dataobject.BaseDO;
import com.deepway.adc.framework.tenant.core.aop.TenantIgnore;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.ToString;

import java.time.LocalDateTime;

/**
 * 标签使用登记 DO，对应 {@code infra_tag_usage} 表。
 *
 * <p>一个 {@code (tagCode, tagValue)} 组合只有一行，只记「用过没有」，不记次数。
 * {@code tagValue} 为空串的是标签级哨兵行，表示这个标签产生过打标结果，与值类型无关；
 * 非空行只对 ENUM 标签写入，表示这个具体选项被打过标。</p>
 */
@TableName("infra_tag_usage")
@KeySequence("infra_tag_usage_seq")
@TenantIgnore
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class TagUsageDO extends BaseDO {

    /** 主键由 infra_tag_usage_seq 生成，手写 upsert 里直接 nextval。 */
    @TableId
    private Long id;
    private String tagCode;
    private String tagValue;
    private LocalDateTime firstUsedTime;
}

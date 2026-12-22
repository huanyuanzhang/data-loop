package com.deepway.adc.datamini.dal.dataobject.tag;

import com.baomidou.mybatisplus.annotation.KeySequence;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.framework.mybatis.core.dataobject.BaseDO;
import com.deepway.adc.framework.tenant.core.aop.TenantIgnore;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.ToString;

/**
 * 实体标签结果 DO，对应 {@code infra_tag_result} 表。
 */
@TableName("infra_tag_result")
@KeySequence("infra_tag_result_seq")
@TenantIgnore
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class TagResultDO extends BaseDO {

    /** PostgreSQL 主键由所有结果分区共享的全局序列生成。 */
    @TableId
    private Long id;
    private String entityType;
    private String entityId;
    private String entityVin;
    private String targetId;
    private String tagCode;
    private String tagName;
    private String valueType;
    private String tagValue;
    private Double tagValueNum;
    private Double confidence;
    private Long startTime;
    private Long endTime;
    private String source;
    private String sourceId;
    private String sourceExt;
    private String resultSource;
    /** 打标器标识，必填：自动打标链路填 {@code tagger.tagger_code}，人工与数采链路填 result_source 同值；空白值由 Service 拒绝写入。 */
    private String taggerKey;
    private String tagTreeVersion;
    private Integer status;
}

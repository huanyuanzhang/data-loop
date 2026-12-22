package com.deepway.adc.data.collection.dal.dataobject.tagging;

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
 * 人员访问码 DO，对应 {@code dc_tag_access_code}。
 *
 * <p>独立于计划的人员级凭证，不保存 plan_id，一条码可访问多个计划。</p>
 */
@TableName(value = "dc_tag_access_code", autoResultMap = true)
@KeySequence("dc_tag_access_code_seq")
@TenantIgnore
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class TagAccessCodeDO extends BaseDO {

    /** 访问码ID，由 dc_tag_access_code_seq 生成。 */
    @TableId
    private Long id;
    /** 8 位访问码，大写字母+数字，全表唯一。 */
    private String accessCode;
    /** 绑定的打标人员姓名。 */
    private String tagger;
    /** 过期时间，到期后不可用于登录。 */
    private LocalDateTime expireTime;
    /** 码状态：1生效中，2已过期，3已停用。见 TagAccessCodeStatusEnum。 */
    private Integer codeStatus;
    /** 最近一次成功登录时间。 */
    private LocalDateTime lastUsedTime;
    /** 备注。 */
    private String remark;
}

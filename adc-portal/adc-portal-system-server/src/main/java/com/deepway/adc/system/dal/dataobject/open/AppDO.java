package com.deepway.adc.system.dal.dataobject.open;

import com.baomidou.mybatisplus.annotation.KeySequence;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.framework.mybatis.core.dataobject.BaseDO;
import com.deepway.adc.framework.tenant.core.aop.TenantIgnore;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.ToString;

/**
 * 开放平台应用 DO，对应 {@code system_open_app} 表。
 *
 * <p>应用属主数据，不允许删除只允许禁用，下线即置 enabledStatus = 2。</p>
 */
@TableName("system_open_app")
@KeySequence("system_open_app_seq")
@TenantIgnore
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class AppDO extends BaseDO {

    /** PostgreSQL 主键由应用序列生成。 */
    @TableId
    private Long id;
    /** 业务唯一标识，创建后不可变更。 */
    private String appCode;
    private String appName;
    /** 应用凭证标识，随请求头明文传输。 */
    private String appKey;
    /** HMAC 密钥，仅在创建与重置时明文返回一次，列表与日志一律脱敏。 */
    private String appSecret;
    /** 启用状态，见 {@link com.deepway.adc.system.enums.open.EnabledStatusEnum}。 */
    private Integer enabledStatus;
    private String description;
}

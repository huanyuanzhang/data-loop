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
 * 开放平台服务组 DO，对应 {@code system_open_service_group} 表。
 *
 * <p>服务组属主数据，不允许删除只允许禁用；禁用后组内 API 对所有应用立即不可调用。</p>
 */
@TableName("system_open_service_group")
@KeySequence("system_open_service_group_seq")
@TenantIgnore
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class ServiceGroupDO extends BaseDO {

    /** PostgreSQL 主键由服务组序列生成。 */
    @TableId
    private Long id;
    private String name;
    private String description;
    /** 启用状态，见 {@link com.deepway.adc.system.enums.open.EnabledStatusEnum}。 */
    private Integer enabledStatus;
}

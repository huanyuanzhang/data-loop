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
 * API 与服务组关联 DO，对应 {@code system_open_api_service_group} 表。
 *
 * <p>移出服务组置 deleted = 1，重新加入时复活本行而非新增，见 {@code ApiServiceGroupMapper.xml}。</p>
 */
@TableName("system_open_api_service_group")
@KeySequence("system_open_api_service_group_seq")
@TenantIgnore
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class ApiServiceGroupDO extends BaseDO {

    /** PostgreSQL 主键由关联序列生成。 */
    @TableId
    private Long id;
    /** 关联 {@code system_open_api.id}。 */
    private Long apiId;
    /** 关联 {@code system_open_service_group.id}。 */
    private Long groupId;
}

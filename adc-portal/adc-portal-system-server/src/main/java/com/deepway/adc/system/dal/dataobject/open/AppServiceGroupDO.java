package com.deepway.adc.system.dal.dataobject.open;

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
 * 应用与服务组授权 DO，对应 {@code system_open_app_service_group} 表。
 *
 * <p>撤销授权置 deleted = 1，重新授权时复活本行并更新有效期而非新增，见 {@code AppServiceGroupMapper.xml}。</p>
 */
@TableName("system_open_app_service_group")
@KeySequence("system_open_app_service_group_seq")
@TenantIgnore
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class AppServiceGroupDO extends BaseDO {

    /** PostgreSQL 主键由授权序列生成。 */
    @TableId
    private Long id;
    /** 关联 {@code system_open_app.id}。 */
    private Long appId;
    /** 关联 {@code system_open_service_group.id}。 */
    private Long groupId;
    /** 过期时间，NULL 表示永不过期。 */
    private LocalDateTime expireAt;
}

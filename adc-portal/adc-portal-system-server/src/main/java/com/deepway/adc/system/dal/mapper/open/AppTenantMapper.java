package com.deepway.adc.system.dal.mapper.open;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.deepway.adc.system.dal.dataobject.open.AppTenantDO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.time.LocalDateTime;

@Mapper
public interface AppTenantMapper extends BaseMapper<AppTenantDO> {

    /**
     * 复活已撤销的租户授权，SQL 见 resources/mapper/open/AppTenantMapper.xml。
     *
     * @param updater 更新人，手写 SQL 绕过框架自动填充，须由调用方传入；为 null 时不更新该列
     * @return 影响行数，0 表示无历史授权，需要新增
     */
    int revive(@Param("appId") Long appId, @Param("tenantId") Long tenantId,
               @Param("expireAt") LocalDateTime expireAt, @Param("updater") String updater);

}

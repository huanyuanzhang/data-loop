package com.deepway.adc.datamini.dal.mapper;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

/**
 * 社交用户绑定表 Mapper（PostgreSQL system_social_user_bind，portal system 模块共享表）
 * <p>
 * 仅服务于任务完成钉钉通知：按登录用户 ID 反查社交用户 ID；表其余列（租户/审计）不映射。
 * ⚠️ 只读查询，禁止在本服务内写该表（归属 portal system 模块维护）。
 */
@Mapper
public interface SystemSocialUserBindMapper {

    /**
     * 按用户 ID + 用户类型 + 社交类型查询绑定的社交用户 ID（deleted=0）
     *
     * @return social_user_id；未绑定时返回 null
     */
    Long selectSocialUserIdByUserId(@Param("userId") Long userId,
                                    @Param("userType") Integer userType,
                                    @Param("socialType") Integer socialType);
}

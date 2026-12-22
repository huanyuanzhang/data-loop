package com.deepway.adc.datamini.repository;

import com.deepway.adc.datamini.dal.mapper.SystemSocialUserBindMapper;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

/**
 * 社交用户绑定 Repository（portal system 模块共享表 system_social_user_bind）。
 * <p>
 * 只服务于任务完成钉钉通知；⚠️ 只读，禁止在本服务内写该表。
 */
@Repository
public class SystemSocialUserBindRepository {

    @Resource
    private SystemSocialUserBindMapper systemSocialUserBindMapper;

    /** 按用户 ID + 用户类型 + 社交类型查询绑定的社交用户 ID，未绑定返回 null。 */
    public Long selectSocialUserIdByUserId(Long userId, Integer userType, Integer socialType) {
        return systemSocialUserBindMapper.selectSocialUserIdByUserId(userId, userType, socialType);
    }

}

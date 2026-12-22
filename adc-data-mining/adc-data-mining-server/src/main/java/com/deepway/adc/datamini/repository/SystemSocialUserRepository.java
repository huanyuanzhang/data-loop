package com.deepway.adc.datamini.repository;

import com.deepway.adc.datamini.dal.mapper.SystemSocialUserMapper;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

/**
 * 社交用户 Repository（portal system 模块共享表 system_social_user）。
 * <p>
 * 只服务于任务完成钉钉通知；⚠️ 只读，禁止在本服务内写该表。
 */
@Repository
public class SystemSocialUserRepository {

    @Resource
    private SystemSocialUserMapper systemSocialUserMapper;

    /** 按主键查询 openid（钉钉场景即钉钉 userId），不存在返回 null。 */
    public String selectOpenidById(Long id) {
        return systemSocialUserMapper.selectOpenidById(id);
    }

}

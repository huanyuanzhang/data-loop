package com.deepway.adc.datamini.dal.mapper;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

/**
 * 社交用户表 Mapper（PostgreSQL system_social_user，portal system 模块共享表）
 * <p>
 * 仅服务于任务完成钉钉通知：按社交用户 ID 查 openid（即钉钉 userId）；表其余列不映射。
 * ⚠️ 只读查询，禁止在本服务内写该表（归属 portal system 模块维护）。
 */
@Mapper
public interface SystemSocialUserMapper {

    /**
     * 按主键查询 openid（deleted=0）
     *
     * @return openid（钉钉场景即钉钉 userId）；不存在时返回 null
     */
    String selectOpenidById(@Param("id") Long id);
}

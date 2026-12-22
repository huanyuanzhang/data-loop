package com.deepway.adc.system.service.open.support;

import cn.hutool.core.collection.CollUtil;
import com.deepway.adc.system.enums.open.OpenCacheKeyConstants;
import com.deepway.adc.system.repository.open.AppServiceGroupRepository;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

import java.util.Collection;

/**
 * 开放平台缓存失效器，由 4 个管控面 ServiceImpl 复用。
 *
 * <p>portal 与 adc-open 共享同一 Redis 实例与 database，管控面数据变更后在此直接 DEL，
 * 使 adc-open 侧的缓存立即失效，而不必等待 TTL 兜底过期。缓存值的结构完全内聚在 adc-open，
 * 本类只删键，不读不写值。</p>
 */
@Slf4j
@Component
public class OpenAuthCacheEvictor {

    @Resource
    private StringRedisTemplate stringRedisTemplate;
    @Resource
    private AppServiceGroupRepository appServiceGroupRepository;

    /**
     * 失效单个应用的鉴权缓存
     */
    public void evictByAppId(Long appId) {
        stringRedisTemplate.delete(OpenCacheKeyConstants.AUTH_CACHE + appId);
        log.info("[evictByAppId] 鉴权缓存已失效, appId={}", appId);
    }

    /**
     * 失效授权了指定服务组的全部应用的鉴权缓存
     *
     * <p>服务组启停与组内成员变化会影响所有授权该组的应用，需先反查 appId 再逐个删除。</p>
     */
    public void evictByGroupIds(Collection<Long> groupIds) {
        if (CollUtil.isEmpty(groupIds)) {
            return;
        }
        appServiceGroupRepository.listAppIdsByGroupIds(groupIds).forEach(this::evictByAppId);
    }

    /**
     * 失效应用凭证缓存，密钥重置与启停时调用，保证 adc-open 立即读到新凭证
     */
    public void evictCredentialByAppKey(String appKey) {
        stringRedisTemplate.delete(OpenCacheKeyConstants.APP_CREDENTIAL + appKey);
        log.info("[evictCredentialByAppKey] 应用凭证缓存已失效, appKey={}", appKey);
    }

    /**
     * 失效租户授权校验缓存，授权与撤销时调用，避免 60 秒兜底 TTL 内继续放行
     */
    public void evictTenant(Long appId, Long tenantId) {
        stringRedisTemplate.delete(OpenCacheKeyConstants.TENANT_AUTHORIZED + appId
                + OpenCacheKeyConstants.KEY_SEPARATOR + tenantId);
        log.info("[evictTenant] 租户授权缓存已失效, appId={}, tenantId={}", appId, tenantId);
    }

}

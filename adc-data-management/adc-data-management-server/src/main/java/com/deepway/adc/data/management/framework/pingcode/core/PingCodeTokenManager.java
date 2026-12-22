package com.deepway.adc.data.management.framework.pingcode.core;

import com.deepway.adc.data.management.framework.pingcode.config.PingCodeProperties;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.util.concurrent.TimeUnit;

/**
 * PingCode Token 管理器
 * <p>
 * 优先从 Redis 获取，过期或不存在时调用 OAuth2 接口刷新
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class PingCodeTokenManager {

    private static final String REDIS_KEY = "pingcode:access_token";
    /** 提前 5 分钟刷新，避免临界过期 */
    private static final long REFRESH_BUFFER_SECONDS = 300;

    private final PingCodeAuthFeignClient authFeignClient;
    private final PingCodeProperties pingCodeProperties;
    private final StringRedisTemplate stringRedisTemplate;

    /**
     * 获取有效的 Bearer Token（格式：Bearer xxx）
     */
    public String getBearerToken() {
        // 1. 优先从 Redis 获取
        String cached = stringRedisTemplate.opsForValue().get(REDIS_KEY);
        if (StringUtils.hasText(cached)) {
            return cached;
        }

        // 2. 缓存未命中，调用 OAuth2 刷新
        return refreshToken();
    }

    /**
     * 使当前缓存的 token 失效（服务端吊销或 token 假活时调用）。
     * 下次调用 getBearerToken() 将强制刷新。
     */
    public void invalidateToken() {
        stringRedisTemplate.delete(REDIS_KEY);
        log.info("[invalidateToken][PingCode Token 缓存已清除]");
    }

    private synchronized String refreshToken() {
        // 双重检查：避免并发刷新
        String cached = stringRedisTemplate.opsForValue().get(REDIS_KEY);
        if (StringUtils.hasText(cached)) {
            return cached;
        }

        try {
            PingCodeTokenResp resp = authFeignClient.authToken(
                    pingCodeProperties.getGrantType(),
                    pingCodeProperties.getClientId(),
                    pingCodeProperties.getClientSecret());

            String bearerToken = "Bearer " + resp.getAccessToken();
            // PingCode 返回的 expires_in 为绝对时间戳（秒）
            long now = System.currentTimeMillis() / 1000;
            long ttlSeconds = Math.max(resp.getExpiresIn() - now - REFRESH_BUFFER_SECONDS, 60);
            stringRedisTemplate.opsForValue().set(REDIS_KEY, bearerToken, ttlSeconds, TimeUnit.SECONDS);

            log.info("[refreshToken][PingCode Token 刷新成功, expiresIn={}s]", resp.getExpiresIn());
            return bearerToken;
        } catch (Exception e) {
            log.error("[refreshToken][PingCode Token 刷新失败]", e);
            return null;
        }
    }
}
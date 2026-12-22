package com.deepway.adc.data.collection.framework.pingcode.core;

import com.deepway.adc.data.collection.framework.pingcode.config.PingCodeProperties;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.util.concurrent.TimeUnit;

/**
 * PingCode Token 管理器。
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class PingCodeTokenManager {

    private static final String REDIS_KEY = "pingcode:access_token";
    /** 提前 5 分钟刷新，避免临界过期。 */
    private static final long REFRESH_BUFFER_SECONDS = 300;

    private final PingCodeAuthFeignClient authFeignClient;
    private final PingCodeProperties pingCodeProperties;
    private final StringRedisTemplate stringRedisTemplate;

    public String getBearerToken() {
        String cached = stringRedisTemplate.opsForValue().get(REDIS_KEY);
        if (StringUtils.hasText(cached)) {
            return cached;
        }
        return refreshToken();
    }

    private synchronized String refreshToken() {
        String cached = stringRedisTemplate.opsForValue().get(REDIS_KEY);
        if (StringUtils.hasText(cached)) {
            return cached;
        }
        if (!StringUtils.hasText(pingCodeProperties.getClientId())
                || !StringUtils.hasText(pingCodeProperties.getClientSecret())) {
            log.warn("[refreshToken][adc.pingcode.client-id/client-secret 未配置]");
            return null;
        }

        try {
            PingCodeTokenResp resp = authFeignClient.authToken(
                    pingCodeProperties.getGrantType(),
                    pingCodeProperties.getClientId(),
                    pingCodeProperties.getClientSecret());
            if (resp == null || !StringUtils.hasText(resp.getAccessToken())) {
                log.warn("[refreshToken][PingCode Token 响应为空]");
                return null;
            }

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

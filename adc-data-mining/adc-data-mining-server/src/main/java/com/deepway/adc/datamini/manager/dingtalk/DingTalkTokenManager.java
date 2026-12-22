package com.deepway.adc.datamini.manager.dingtalk;

import com.deepway.adc.datamini.config.MiningTaskProperties;
import com.deepway.adc.datamini.manager.dto.DingTalkTokenRespDTO;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.util.Map;
import java.util.concurrent.TimeUnit;
import com.deepway.adc.datamini.dal.redis.DingTalkRedisKeyConstants;

/**
 * 钉钉 access_token 管理器（对齐 collection 服务同名实现）。
 */
@Component
@Slf4j
public class DingTalkTokenManager {

    /** 提前 5 分钟刷新，避免临界过期。 */
    private static final long REFRESH_BUFFER_SECONDS = 300;

    @Resource
    private DingTalkTokenFeignClient tokenFeignClient;
    @Resource
    private MiningTaskProperties miningTaskProperties;
    @Resource
    private StringRedisTemplate stringRedisTemplate;

    public String getAccessToken() {
        String cached = stringRedisTemplate.opsForValue().get(DingTalkRedisKeyConstants.ACCESS_TOKEN);
        if (StringUtils.hasText(cached)) {
            return cached;
        }
        return refreshToken();
    }

    /**
     * 主动失效缓存中的 access_token，下次获取时重新申请。
     * 用于接口返回 token 失效错误码时的兜底刷新。
     */
    public void invalidateAccessToken() {
        stringRedisTemplate.delete(DingTalkRedisKeyConstants.ACCESS_TOKEN);
    }

    private synchronized String refreshToken() {
        String cached = stringRedisTemplate.opsForValue().get(DingTalkRedisKeyConstants.ACCESS_TOKEN);
        if (StringUtils.hasText(cached)) {
            return cached;
        }
        MiningTaskProperties.DingTalk dingTalk = miningTaskProperties.getDingtalk();
        if (!StringUtils.hasText(dingTalk.getAppKey()) || !StringUtils.hasText(dingTalk.getAppSecret())) {
            log.warn("[refreshToken][dataclip.mining-task.dingtalk.app-key/app-secret 未配置]");
            return null;
        }

        try {
            DingTalkTokenRespDTO resp = tokenFeignClient.getAccessToken(Map.of(
                    "appKey", dingTalk.getAppKey(),
                    "appSecret", dingTalk.getAppSecret()));
            if (resp == null || !StringUtils.hasText(resp.getAccessToken())) {
                log.warn("[refreshToken][钉钉 Token 响应为空]");
                return null;
            }

            // 钉钉 expireIn 为相对秒数，预留缓冲期后写入 Redis
            long expireIn = resp.getExpireIn() != null ? resp.getExpireIn() : 7200L;
            long ttlSeconds = Math.max(expireIn - REFRESH_BUFFER_SECONDS, 60);
            stringRedisTemplate.opsForValue().set(DingTalkRedisKeyConstants.ACCESS_TOKEN, resp.getAccessToken(), ttlSeconds, TimeUnit.SECONDS);
            log.info("[refreshToken][钉钉 Token 刷新成功, expireIn={}s]", expireIn);
            return resp.getAccessToken();
        } catch (Exception e) {
            log.error("[refreshToken][钉钉 Token 刷新失败]", e);
            return null;
        }
    }

}

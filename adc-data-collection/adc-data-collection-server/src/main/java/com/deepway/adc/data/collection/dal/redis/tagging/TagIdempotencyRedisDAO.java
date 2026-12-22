package com.deepway.adc.data.collection.dal.redis.tagging;

import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Repository;

import java.util.concurrent.TimeUnit;

/**
 * 打点幂等 Redis DAO。
 *
 * <p>离线重放会重复上报同一 clientRequestId，用 SETNX 保证同一请求只结算一次。
 * 命中已存在的 key 说明是重放，Service 直接忽略并返回成功，不重复写记录。</p>
 */
@Repository
@Slf4j
public class TagIdempotencyRedisDAO {

    private static final String CLIENT_REQUEST_KEY = "dc:tag:record:client-req:%s";
    /** 幂等键保留时长，覆盖离线重放的最大滞后窗口。 */
    private static final long IDEMPOTENT_EXPIRE_HOURS = 48L;

    @Resource
    private StringRedisTemplate stringRedisTemplate;

    /** 首次出现返回 true；已存在（重放）返回 false。clientRequestId 为空时不做幂等，返回 true。 */
    public boolean tryAcquire(String clientRequestId) {
        if (clientRequestId == null || clientRequestId.isBlank()) {
            return true;
        }
        Boolean ok = stringRedisTemplate.opsForValue().setIfAbsent(formatKey(clientRequestId), "1", IDEMPOTENT_EXPIRE_HOURS, TimeUnit.HOURS);
        return Boolean.TRUE.equals(ok);
    }

    private static String formatKey(String clientRequestId) {
        return String.format(CLIENT_REQUEST_KEY, clientRequestId);
    }
}

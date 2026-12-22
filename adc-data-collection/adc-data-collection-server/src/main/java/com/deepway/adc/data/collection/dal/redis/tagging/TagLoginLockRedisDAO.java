package com.deepway.adc.data.collection.dal.redis.tagging;

import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Repository;

import java.util.concurrent.TimeUnit;

/**
 * 打标台登录失败锁定 Redis DAO。
 *
 * <p>按访问码计数连续失败次数，达到阈值后在窗口内拒绝登录，防爆破。
 * 计数键自带 TTL，窗口结束自动解锁；登录成功清零。</p>
 */
@Repository
@Slf4j
public class TagLoginLockRedisDAO {

    private static final String FAIL_COUNT_KEY = "dc:tag:station:login-fail:%s";
    /** 连续失败达到该次数即锁定。 */
    private static final int MAX_FAIL_COUNT = 5;
    /** 失败计数 / 锁定窗口，分钟。 */
    private static final long LOCK_WINDOW_MINUTES = 15L;

    @Resource
    private StringRedisTemplate stringRedisTemplate;

    /** 记一次失败，返回累计失败次数；首次失败时设置窗口 TTL。 */
    public long recordFailure(String accessCode) {
        String key = formatKey(accessCode);
        Long count = stringRedisTemplate.opsForValue().increment(key);
        long current = count == null ? 1L : count;
        if (current == 1L) {
            stringRedisTemplate.expire(key, LOCK_WINDOW_MINUTES, TimeUnit.MINUTES);
        }
        return current;
    }

    /** 是否已锁定（失败次数达阈值且仍在窗口内）。 */
    public boolean isLocked(String accessCode) {
        String value = stringRedisTemplate.opsForValue().get(formatKey(accessCode));
        return value != null && Long.parseLong(value) >= MAX_FAIL_COUNT;
    }

    /** 锁定剩余分钟数，向上取整；未锁定返回 0。 */
    public long getLockRemainMinutes(String accessCode) {
        Long seconds = stringRedisTemplate.getExpire(formatKey(accessCode), TimeUnit.SECONDS);
        if (seconds == null || seconds <= 0) {
            return 0L;
        }
        return (seconds + 59) / 60;
    }

    /** 登录成功清零计数。 */
    public void clear(String accessCode) {
        stringRedisTemplate.delete(formatKey(accessCode));
    }

    public int getMaxFailCount() {
        return MAX_FAIL_COUNT;
    }

    private static String formatKey(String accessCode) {
        return String.format(FAIL_COUNT_KEY, accessCode);
    }
}

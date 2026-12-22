package com.deepway.adc.data.collection.dal.redis.tagging;

import com.deepway.adc.data.collection.service.dto.tagging.TagStationSessionDTO;
import com.deepway.adc.framework.common.util.json.JsonUtils;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Repository;

import java.util.concurrent.TimeUnit;

/**
 * 打标台会话 Redis DAO。会话以 stationToken 为键，TTL 8 小时，每次访问滑动续期。
 */
@Repository
@Slf4j
public class TagStationSessionRedisDAO {

    private static final String SESSION_KEY = "dc:tag:station:session:%s";
    private static final long SESSION_EXPIRE_HOURS = 8L;

    @Resource
    private StringRedisTemplate stringRedisTemplate;

    /** 签发 / 覆盖会话。 */
    public void save(TagStationSessionDTO session) {
        stringRedisTemplate.opsForValue().set(formatKey(session.getStationToken()), JsonUtils.toJsonString(session), SESSION_EXPIRE_HOURS, TimeUnit.HOURS);
    }

    /** 读取会话并滑动续期；不存在返回 null（令牌失效）。 */
    public TagStationSessionDTO get(String stationToken) {
        String key = formatKey(stationToken);
        String json = stringRedisTemplate.opsForValue().get(key);
        if (json == null) {
            return null;
        }
        // 活跃会话每次访问续期，避免打标途中过期。
        stringRedisTemplate.expire(key, SESSION_EXPIRE_HOURS, TimeUnit.HOURS);
        return JsonUtils.parseObject(json, TagStationSessionDTO.class);
    }

    /** 登出删除会话。 */
    public void delete(String stationToken) {
        stringRedisTemplate.delete(formatKey(stationToken));
    }

    private static String formatKey(String stationToken) {
        return String.format(SESSION_KEY, stationToken);
    }
}

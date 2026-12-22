package com.deepway.adc.data.management.repository.impl;

import com.deepway.adc.data.management.repository.PingCodeCacheRepository;
import org.springframework.data.redis.core.RedisTemplate;
import org.springframework.stereotype.Repository;

import jakarta.annotation.Resource;
import java.util.Map;
import java.util.concurrent.TimeUnit;

/**
 * PingCode 相关 Redis 缓存操作实现
 */
@Repository
public class PingCodeCacheRepositoryImpl implements PingCodeCacheRepository {

    // Redis key 格式: pingcode:{业务}:{projectId}
    private static final String CHUANGJIANLAIYUAN_TUI_ID_KEY = "pingcode:chuangjianlaiyuan-tui";
    private static final String CHUANGJIANLAIYUAN_TRIGGER_ID_KEY = "pingcode:chuangjianlaiyuan-trigger";
    private static final String CHUANGJIANLAIYUAN_MPCI_ID_KEY = "pingcode:chuangjianlaiyuan-mpci";
    private static final String VEHICLE_OPTIONS_KEY = "pingcode:vehicle-options";
    private static final String BUG_LEVEL_OPTIONS_KEY = "pingcode:bug-level-options";

    @Resource
    private RedisTemplate redisTemplate;

    @Override
    public void saveChuangjianlaiyuanTuiId(String projectId, String tuiId) {
        redisTemplate.opsForValue().set(buildProjectKey(CHUANGJIANLAIYUAN_TUI_ID_KEY, projectId), tuiId, 7, TimeUnit.DAYS);
    }

    @Override
    public String getChuangjianlaiyuanTuiId(String projectId) {
        return (String) redisTemplate.opsForValue().get(buildProjectKey(CHUANGJIANLAIYUAN_TUI_ID_KEY, projectId));
    }

    @Override
    public void saveChuangjianlaiyuanTriggerId(String projectId, String triggerId) {
        redisTemplate.opsForValue().set(buildProjectKey(CHUANGJIANLAIYUAN_TRIGGER_ID_KEY, projectId), triggerId, 7, TimeUnit.DAYS);
    }

    @Override
    public String getChuangjianlaiyuanTriggerId(String projectId) {
        return (String) redisTemplate.opsForValue().get(buildProjectKey(CHUANGJIANLAIYUAN_TRIGGER_ID_KEY, projectId));
    }

    @Override
    public void saveChuangjianlaiyuanMpciId(String projectId, String mpciId) {
        redisTemplate.opsForValue().set(buildProjectKey(CHUANGJIANLAIYUAN_MPCI_ID_KEY, projectId), mpciId, 7, TimeUnit.DAYS);
    }

    @Override
    public void saveVehicleOptions(String projectId, Map<String, String> options) {
        String key = buildProjectKey(VEHICLE_OPTIONS_KEY, projectId);
        redisTemplate.delete(key);
        redisTemplate.opsForHash().putAll(key, options);
    }

    @Override
    public String getVehicleNoByOptionId(String projectId, String optionId) {
        Object value = redisTemplate.opsForHash().get(buildProjectKey(VEHICLE_OPTIONS_KEY, projectId), optionId);
        return value != null ? value.toString() : null;
    }

    @Override
    public void saveBugLevelOptions(String projectId, Map<String, String> options) {
        String key = buildProjectKey(BUG_LEVEL_OPTIONS_KEY, projectId);
        redisTemplate.delete(key);
        redisTemplate.opsForHash().putAll(key, options);
    }

    @Override
    public String getBugLevelByOptionId(String projectId, String optionId) {
        Object value = redisTemplate.opsForHash().get(buildProjectKey(BUG_LEVEL_OPTIONS_KEY, projectId), optionId);
        return value != null ? value.toString() : null;
    }

    private String buildProjectKey(String key, String projectId) {
        return key + ":" + projectId;
    }
}

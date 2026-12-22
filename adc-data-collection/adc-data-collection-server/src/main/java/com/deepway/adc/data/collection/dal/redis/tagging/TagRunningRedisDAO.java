package com.deepway.adc.data.collection.dal.redis.tagging;

import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Repository;

import java.util.Map;

/**
 * 打标台「进行中打点」状态 Redis DAO。
 *
 * <p>以作业为 key 的 Hash：field = planItemId，value = 服务端盖章的开始毫秒时间戳。
 * 开始打点用 HSETNX 保证同按钮并发只有一次成功；停止打点结算后删除 field。
 * 进行中的打点态是易失的运行态，不落库，服务重启后由前端离线重放兜底。</p>
 */
@Repository
@Slf4j
public class TagRunningRedisDAO {

    private static final String RUNNING_KEY = "dc:tag:station:running:%s";

    @Resource
    private StringRedisTemplate stringRedisTemplate;

    /**
     * 尝试开始打点。HSETNX 原子写入，返回 true 表示本次抢到，false 表示该按钮已在打点中。
     */
    public boolean startIfAbsent(Long taskId, Long planItemId, long startMillis) {
        Boolean ok = stringRedisTemplate.opsForHash().putIfAbsent(formatKey(taskId), String.valueOf(planItemId), String.valueOf(startMillis));
        return Boolean.TRUE.equals(ok);
    }

    /** 读取某按钮进行中打点的开始毫秒；不存在返回 null。 */
    public Long getStart(Long taskId, Long planItemId) {
        Object value = stringRedisTemplate.opsForHash().get(formatKey(taskId), String.valueOf(planItemId));
        return value == null ? null : Long.parseLong(value.toString());
    }

    /** 停止打点：删除 field 并返回原开始毫秒；不存在返回 null。 */
    public Long stop(Long taskId, Long planItemId) {
        String field = String.valueOf(planItemId);
        String key = formatKey(taskId);
        Object value = stringRedisTemplate.opsForHash().get(key, field);
        if (value == null) {
            return null;
        }
        stringRedisTemplate.opsForHash().delete(key, field);
        return Long.parseLong(value.toString());
    }

    /** 读取某作业全部进行中打点（field=planItemId, value=startMillis），提交前结算用。 */
    public Map<Object, Object> entries(Long taskId) {
        return stringRedisTemplate.opsForHash().entries(formatKey(taskId));
    }

    /** 清空某作业的进行中打点态（提交 / 作废后）。 */
    public void clear(Long taskId) {
        stringRedisTemplate.delete(formatKey(taskId));
    }

    private static String formatKey(Long taskId) {
        return String.format(RUNNING_KEY, taskId);
    }
}

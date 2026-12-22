package com.deepway.adc.data.collection.service.tagging.support;

import com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
import org.springframework.stereotype.Component;

import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;

import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;
import static com.deepway.adc.data.collection.enums.tagging.TagClipMatchPolicyEnum.CLIP_LOCK_PREFIX;
import static com.deepway.adc.data.collection.enums.tagging.TagClipMatchPolicyEnum.LOCK_WAIT_SECONDS;

/** MQ、管理端及批量任务共用分布式锁；不指定租期，由 Redisson 看门狗续期。 */
@Component
@Slf4j
public class TagClipMatchLockManager {

    @Resource
    private RedissonClient redissonClient;

    public <T> T execute(String clipId, Supplier<T> action) {
        RLock lock;
        boolean acquired;
        try {
            lock = redissonClient.getLock(CLIP_LOCK_PREFIX + clipId);
            acquired = lock.tryLock(LOCK_WAIT_SECONDS, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw exception(TagErrorCodeConstants.TAG_CLIP_MATCH_INTERRUPTED);
        } catch (RuntimeException e) {
            log.error("[execute] CLIP 锁服务不可用，clipId={}", clipId, e);
            throw exception(TagErrorCodeConstants.TAG_CLIP_MATCH_LOCK_UNAVAILABLE);
        }
        if (!acquired) {
            throw exception(TagErrorCodeConstants.TAG_CLIP_MATCH_BUSY);
        }
        try {
            return action.get();
        } finally {
            try {
                if (lock.isHeldByCurrentThread()) {
                    lock.unlock();
                }
            } catch (RuntimeException e) {
                // 解锁异常不能覆盖已完成的业务结果；锁最终由看门狗失效回收。
                log.error("[execute] CLIP 解锁失败，clipId={}", clipId, e);
            }
        }
    }
}

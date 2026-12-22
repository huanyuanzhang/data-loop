package com.deepway.adc.data.collection.job.aop;

import com.deepway.adc.data.collection.framework.datalake.config.DataLakeProperties;
import com.deepway.adc.framework.tenant.core.context.TenantContextHolder;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.aspectj.lang.ProceedingJoinPoint;
import org.aspectj.lang.annotation.Around;
import org.aspectj.lang.annotation.Aspect;
import org.aspectj.lang.reflect.MethodSignature;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
import org.slf4j.MDC;
import org.springframework.stereotype.Component;

import java.lang.reflect.Method;
import java.util.UUID;
import java.util.concurrent.TimeUnit;

/**
 * 定时任务分布式锁切面。
 * <p>
 * 默认行为：所有 @Scheduled 方法执行前获取分布式锁，同一时刻仅一个节点执行。
 * 若方法标注 {@link RunOnEveryNode}，则跳过锁，每个节点独立执行。
 */
@Slf4j
@Aspect
@Component
@RequiredArgsConstructor
public class ScheduledTaskLockAspect {

    /** 锁等待时间：0秒（不阻塞，获取不到立即返回） */
    private static final long LOCK_WAIT_SECONDS = 0;
    /** 锁自动释放时间：55秒（小于60秒调度周期，防止死锁） */
    private static final long LOCK_LEASE_SECONDS = 55;

    private final RedissonClient redissonClient;
    private final DataLakeProperties dataLakeProperties;

    @Around("@annotation(org.springframework.scheduling.annotation.Scheduled)"
            + " && within(com.deepway.adc.data.collection..*)")
    public Object aroundScheduledTask(ProceedingJoinPoint joinPoint) throws Throwable {
        Method method = ((MethodSignature) joinPoint.getSignature()).getMethod();
        String taskName = method.getName();
        if (method.isAnnotationPresent(RunOnEveryNode.class)) {
            return executeOnEveryNode(joinPoint, taskName);
        }

        String lockKey = buildLockKey(method);
        return executeWithDistributedLock(joinPoint, lockKey, taskName);
    }

    private Object executeOnEveryNode(ProceedingJoinPoint joinPoint, String taskName) throws Throwable {
        TenantContextHolder.setTenantId(dataLakeProperties.getDefaultTenantId());
        MDC.put("tid", UUID.randomUUID().toString().replace("-", ""));
        try {
            log.info("[{}][跳过分布式锁，每个节点执行]", taskName);
            Object result = joinPoint.proceed();
            log.info("[{}][执行完成]", taskName);
            return result;
        } catch (Exception e) {
            log.error("[{}][执行异常]", taskName, e);
            return null;
        } finally {
            TenantContextHolder.clear();
            MDC.clear();
        }
    }

    private Object executeWithDistributedLock(ProceedingJoinPoint joinPoint, String lockKey, String taskName) throws Throwable {
        RLock lock = redissonClient.getLock(lockKey);
        boolean locked = false;
        // 定时任务在后台线程执行，不经过 HTTP Filter 链，需手动设置租户上下文
        TenantContextHolder.setTenantId(dataLakeProperties.getDefaultTenantId());
        MDC.put("tid", UUID.randomUUID().toString().replace("-", ""));
        try {
            locked = lock.tryLock(LOCK_WAIT_SECONDS, LOCK_LEASE_SECONDS, TimeUnit.SECONDS);
            if (!locked) {
                log.debug("[{}][获取分布式锁失败，跳过本次执行（其他节点正在执行）]", taskName);
                return null;
            }
            log.info("[{}][开始执行]", taskName);
            Object result = joinPoint.proceed();
            log.info("[{}][执行完成]", taskName);
            return result;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            log.error("[{}][获取分布式锁被中断]", taskName, e);
            return null;
        } catch (Exception e) {
            log.error("[{}][执行异常]", taskName, e);
            return null;
        } finally {
            if (locked && lock.isHeldByCurrentThread()) {
                lock.unlock();
            }
            TenantContextHolder.clear();
            MDC.clear();
        }
    }

    private String buildLockKey(Method method) {
        return "lock:scheduled:" + method.getDeclaringClass().getName() + "#" + method.getName();
    }
}

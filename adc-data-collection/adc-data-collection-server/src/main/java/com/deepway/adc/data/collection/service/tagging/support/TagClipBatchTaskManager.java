package com.deepway.adc.data.collection.service.tagging.support;

import com.deepway.adc.data.collection.service.dto.tagging.TagClipBatchMatchRespDTO;
import com.deepway.adc.data.collection.enums.tagging.TagClipBatchStatusEnum;
import com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants;
import com.deepway.adc.framework.common.exception.ServiceException;
import com.deepway.adc.framework.common.util.json.JsonUtils;
import jakarta.annotation.PreDestroy;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.redisson.api.RBucket;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
import org.redisson.client.codec.StringCodec;
import org.springframework.context.annotation.DependsOn;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.SynchronousQueue;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Consumer;
import java.util.function.Supplier;

import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;
import static com.deepway.adc.data.collection.enums.tagging.TagClipMatchPolicyEnum.BATCH_SIZE;
import static com.deepway.adc.data.collection.enums.tagging.TagClipMatchPolicyEnum.COORDINATOR_THREADS;
import static com.deepway.adc.data.collection.enums.tagging.TagClipMatchPolicyEnum.COORDINATOR_THREAD_NAME;
import static com.deepway.adc.data.collection.enums.tagging.TagClipMatchPolicyEnum.ERROR_LENGTH;
import static com.deepway.adc.data.collection.enums.tagging.TagClipMatchPolicyEnum.GLOBAL_LOCK;
import static com.deepway.adc.data.collection.enums.tagging.TagClipMatchPolicyEnum.KEEP_ALIVE_MILLIS;
import static com.deepway.adc.data.collection.enums.tagging.TagClipMatchPolicyEnum.QUEUED_TIMEOUT_MILLIS;
import static com.deepway.adc.data.collection.enums.tagging.TagClipMatchPolicyEnum.RETENTION_DAYS;
import static com.deepway.adc.data.collection.enums.tagging.TagClipMatchPolicyEnum.SHUTDOWN_CHECK_SECONDS;
import static com.deepway.adc.data.collection.enums.tagging.TagClipMatchPolicyEnum.TASK_ID_PATTERN;
import static com.deepway.adc.data.collection.enums.tagging.TagClipMatchPolicyEnum.TASK_LOCK_PREFIX;
import static com.deepway.adc.data.collection.enums.tagging.TagClipMatchPolicyEnum.TASK_PREFIX;
import static com.deepway.adc.data.collection.enums.tagging.TagClipMatchPolicyEnum.WORKER_THREADS;
import static com.deepway.adc.data.collection.enums.tagging.TagClipMatchPolicyEnum.WORKER_THREAD_NAME;

/** 有界线程池与 Redis 进度；集群同一时刻只运行一个批量任务，避免重复提交放大并发。 */
@Component
@DependsOn({"tagClipRepository", "clipMatchEngine", "tagResultRpcManager", "tagClipMatchLockManager"})
@Slf4j
public class TagClipBatchTaskManager {

    private final AtomicInteger workerSequence = new AtomicInteger();
    private final ThreadPoolExecutor coordinator = new ThreadPoolExecutor(COORDINATOR_THREADS, COORDINATOR_THREADS, KEEP_ALIVE_MILLIS, TimeUnit.MILLISECONDS, new SynchronousQueue<>(), runnable -> new Thread(runnable, COORDINATOR_THREAD_NAME), new ThreadPoolExecutor.AbortPolicy());
    private final ThreadPoolExecutor workers = new ThreadPoolExecutor(WORKER_THREADS, WORKER_THREADS, KEEP_ALIVE_MILLIS, TimeUnit.MILLISECONDS, new ArrayBlockingQueue<>(BATCH_SIZE), runnable -> new Thread(runnable, WORKER_THREAD_NAME + workerSequence.incrementAndGet()), new ThreadPoolExecutor.AbortPolicy());

    @Resource
    private RedissonClient redissonClient;

    public TagClipBatchMatchRespDTO submit(Consumer<TagClipBatchMatchRespDTO> action) {
        TagClipBatchMatchRespDTO task = new TagClipBatchMatchRespDTO();
        task.setTaskId(UUID.randomUUID().toString());
        task.setTaskStatus(TagClipBatchStatusEnum.QUEUED.getCode());
        task.setLastId(0L);
        task.setCreateTime(System.currentTimeMillis());
        try {
            if (redissonClient.getLock(GLOBAL_LOCK).isLocked()) {
                throw exception(TagErrorCodeConstants.TAG_CLIP_BATCH_BUSY);
            }
            save(task);
            // 返回独立快照，不能让后台线程改变 HTTP 正在序列化的响应对象。
            TagClipBatchMatchRespDTO response = JsonUtils.parseObject(JsonUtils.toJsonString(task), TagClipBatchMatchRespDTO.class);
            coordinator.execute(() -> execute(task, action));
            return response;
        } catch (ServiceException e) {
            throw e;
        } catch (RuntimeException e) {
            log.error("[submit] 提交 CLIP 批量任务失败，taskId={}", task.getTaskId(), e);
            task.setTaskStatus(TagClipBatchStatusEnum.FAILED.getCode());
            task.setErrorMessage("任务提交失败，请重新提交");
            saveQuietly(task);
            throw exception(TagErrorCodeConstants.TAG_CLIP_BATCH_UNAVAILABLE);
        }
    }

    private void execute(TagClipBatchMatchRespDTO task, Consumer<TagClipBatchMatchRespDTO> action) {
        RLock globalLock = redissonClient.getLock(GLOBAL_LOCK);
        RLock ownerLock = redissonClient.getLock(TASK_LOCK_PREFIX + task.getTaskId());
        boolean globalAcquired = false;
        boolean ownerAcquired = false;
        try {
            globalAcquired = globalLock.tryLock();
            if (!globalAcquired) {
                throw exception(TagErrorCodeConstants.TAG_CLIP_BATCH_BUSY);
            }
            ownerAcquired = ownerLock.tryLock();
            if (!ownerAcquired) {
                throw exception(TagErrorCodeConstants.TAG_CLIP_BATCH_BUSY);
            }
            task.setTaskStatus(TagClipBatchStatusEnum.RUNNING.getCode());
            save(task);
            action.accept(task);
            task.setTaskStatus(TagClipBatchStatusEnum.COMPLETED.getCode());
        } catch (RuntimeException e) {
            task.setTaskStatus(TagClipBatchStatusEnum.FAILED.getCode());
            String message = e.getMessage() == null ? "批量匹配执行失败" : e.getMessage();
            task.setErrorMessage(message.substring(0, Math.min(message.length(), ERROR_LENGTH)));
            log.error("[execute] CLIP 批量任务失败，taskId={}", task.getTaskId(), e);
        } finally {
            saveQuietly(task);
            release(ownerLock, ownerAcquired);
            release(globalLock, globalAcquired);
        }
    }

    /** 调用者必须等待本批全部 future 结束后再提交下一批，队列最多容纳一批。 */
    public <T> CompletableFuture<T> matchAsync(Supplier<T> action) {
        return CompletableFuture.supplyAsync(action, workers);
    }

    public void awaitBatch(List<? extends CompletableFuture<?>> futures) {
        CompletableFuture.allOf(futures.toArray(new CompletableFuture<?>[0])).join();
    }

    public void save(TagClipBatchMatchRespDTO task) {
        task.setUpdateTime(System.currentTimeMillis());
        RBucket<String> bucket = redissonClient.getBucket(TASK_PREFIX + task.getTaskId(), StringCodec.INSTANCE);
        bucket.set(JsonUtils.toJsonString(task), Duration.ofDays(RETENTION_DAYS));
    }

    public TagClipBatchMatchRespDTO get(String taskId) {
        if (taskId == null || !taskId.matches(TASK_ID_PATTERN)) {
            throw exception(TagErrorCodeConstants.TAG_CLIP_BATCH_NOT_EXISTS);
        }
        try {
            RBucket<String> bucket = redissonClient.getBucket(TASK_PREFIX + taskId, StringCodec.INSTANCE);
            TagClipBatchMatchRespDTO task = JsonUtils.parseObject(bucket.get(), TagClipBatchMatchRespDTO.class);
            if (task == null) {
                throw exception(TagErrorCodeConstants.TAG_CLIP_BATCH_NOT_EXISTS);
            }
            boolean running = TagClipBatchStatusEnum.RUNNING.getCode().equals(task.getTaskStatus());
            boolean queuedExpired = TagClipBatchStatusEnum.QUEUED.getCode().equals(task.getTaskStatus()) && System.currentTimeMillis() - task.getCreateTime() > QUEUED_TIMEOUT_MILLIS;
            if ((running || queuedExpired) && !redissonClient.getLock(TASK_LOCK_PREFIX + taskId).isLocked()) {
                // 先重读，避免恰好完成并释放锁后，把旧的 RUNNING 快照误判为中断。
                task = JsonUtils.parseObject(bucket.get(), TagClipBatchMatchRespDTO.class);
                if (task == null) {
                    throw exception(TagErrorCodeConstants.TAG_CLIP_BATCH_NOT_EXISTS);
                }
                if (TagClipBatchStatusEnum.RUNNING.getCode().equals(task.getTaskStatus()) || TagClipBatchStatusEnum.QUEUED.getCode().equals(task.getTaskStatus())) {
                    task.setTaskStatus(TagClipBatchStatusEnum.INTERRUPTED.getCode());
                    task.setErrorMessage("执行实例已停止，进度仅包含已完成批次；请按原条件重新提交");
                }
            }
            return task;
        } catch (ServiceException e) {
            throw e;
        } catch (RuntimeException e) {
            log.error("[get] 查询 CLIP 批量任务失败，taskId={}", taskId, e);
            throw exception(TagErrorCodeConstants.TAG_CLIP_BATCH_UNAVAILABLE);
        }
    }

    private void saveQuietly(TagClipBatchMatchRespDTO task) {
        try {
            save(task);
        } catch (RuntimeException e) {
            log.error("[saveQuietly] 保存 CLIP 任务进度失败，taskId={}", task.getTaskId(), e);
        }
    }

    private void release(RLock lock, boolean acquired) {
        try {
            if (acquired && lock.isHeldByCurrentThread()) {
                lock.unlock();
            }
        } catch (RuntimeException e) {
            log.error("[release] 释放 CLIP 任务锁失败", e);
        }
    }

    @PreDestroy
    public void destroy() {
        // 中断协调器使其不再读取下一批；不清空工作队列，确保本批 future 都能完成。
        coordinator.shutdownNow();
        workers.shutdown();
        boolean interrupted = false;
        for (ThreadPoolExecutor executor : List.of(workers, coordinator)) {
            while (!executor.isTerminated()) {
                try {
                    if (!executor.awaitTermination(SHUTDOWN_CHECK_SECONDS, TimeUnit.SECONDS)) {
                        log.warn("[destroy] 等待 CLIP 当前批次结束，active={}", executor.getActiveCount());
                    }
                } catch (InterruptedException e) {
                    // 必须等后台退出后才允许 Spring 销毁 Redis、数据源等依赖。
                    interrupted = true;
                }
            }
        }
        if (interrupted) {
            Thread.currentThread().interrupt();
        }
    }
}

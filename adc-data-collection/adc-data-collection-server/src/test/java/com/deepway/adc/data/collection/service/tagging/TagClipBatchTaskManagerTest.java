package com.deepway.adc.data.collection.service.tagging;

import com.deepway.adc.data.collection.service.dto.tagging.TagClipBatchMatchRespDTO;
import com.deepway.adc.data.collection.enums.tagging.TagClipBatchStatusEnum;
import com.deepway.adc.data.collection.service.tagging.support.TagClipBatchTaskManager;
import com.deepway.adc.data.collection.service.tagging.support.TagClipMatchLockManager;
import com.deepway.adc.framework.common.exception.ServiceException;
import org.junit.jupiter.api.Test;
import org.redisson.api.RBucket;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
import org.redisson.client.codec.StringCodec;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class TagClipBatchTaskManagerTest {

    @Test
    void boundedPoolRunsFourClipsConcurrentlyAndCompletesEveryFuture() throws Exception {
        TagClipBatchTaskManager manager = new TagClipBatchTaskManager();
        CountDownLatch entered = new CountDownLatch(4);
        CountDownLatch release = new CountDownLatch(1);
        AtomicInteger active = new AtomicInteger();
        AtomicInteger peak = new AtomicInteger();
        List<CompletableFuture<Integer>> futures = new ArrayList<>();
        try {
            for (int i = 0; i < 500; i++) {
                futures.add(manager.matchAsync(() -> {
                    int running = active.incrementAndGet();
                    peak.accumulateAndGet(running, Math::max);
                    entered.countDown();
                    try {
                        if (!release.await(5, TimeUnit.SECONDS)) {
                            throw new IllegalStateException("test barrier timeout");
                        }
                        return 1;
                    } catch (InterruptedException e) {
                        Thread.currentThread().interrupt();
                        throw new IllegalStateException(e);
                    } finally {
                        active.decrementAndGet();
                    }
                }));
            }
            assertTrue(entered.await(5, TimeUnit.SECONDS));
            assertEquals(4, active.get());
            assertTrue(futures.stream().noneMatch(CompletableFuture::isDone));
            release.countDown();
            CompletableFuture.allOf(futures.toArray(new CompletableFuture<?>[0])).get(10, TimeUnit.SECONDS);
            assertEquals(4, peak.get());
            assertEquals(500, futures.stream().mapToInt(CompletableFuture::join).sum());
        } finally {
            release.countDown();
            manager.destroy();
        }
    }

    @Test
    void submitReturnsSnapshotBeforeBackgroundCompletesAndPersistsFinalStatus() throws Exception {
        RedissonClient redis = mock(RedissonClient.class);
        RLock global = mock(RLock.class);
        RLock owner = mock(RLock.class);
        RBucket<String> bucket = mock(RBucket.class);
        when(redis.getLock(contains(":running"))).thenReturn(global);
        when(redis.getLock(contains(":owner:"))).thenReturn(owner);
        when(global.tryLock()).thenReturn(true);
        when(owner.tryLock()).thenReturn(true);
        when(global.isHeldByCurrentThread()).thenReturn(true);
        when(owner.isHeldByCurrentThread()).thenReturn(true);
        when(redis.<String>getBucket(anyString(), eq(StringCodec.INSTANCE))).thenReturn(bucket);
        AtomicReference<String> persisted = new AtomicReference<>();
        CountDownLatch finished = new CountDownLatch(1);
        doAnswer(invocation -> {
            String value = invocation.getArgument(0);
            persisted.set(value);
            if (value.contains("\"taskStatus\":3")) {
                finished.countDown();
            }
            return null;
        }).when(bucket).set(anyString(), any(Duration.class));
        when(bucket.get()).thenAnswer(invocation -> persisted.get());
        TagClipBatchTaskManager manager = new TagClipBatchTaskManager();
        ReflectionTestUtils.setField(manager, "redissonClient", redis);
        CountDownLatch entered = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        try {
            TagClipBatchMatchRespDTO response = manager.submit(task -> {
                entered.countDown();
                try {
                    if (!release.await(5, TimeUnit.SECONDS)) {
                        throw new IllegalStateException("test barrier timeout");
                    }
                    task.setProcessedCount(500L);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    throw new IllegalStateException(e);
                }
            });
            assertTrue(entered.await(5, TimeUnit.SECONDS));
            assertEquals(TagClipBatchStatusEnum.QUEUED.getCode(), response.getTaskStatus());
            assertEquals(0L, response.getProcessedCount());
            release.countDown();
            assertTrue(finished.await(5, TimeUnit.SECONDS));
            TagClipBatchMatchRespDTO finalState = manager.get(response.getTaskId());
            assertEquals(TagClipBatchStatusEnum.COMPLETED.getCode(), finalState.getTaskStatus());
            assertEquals(500L, finalState.getProcessedCount());
            assertEquals(0L, response.getProcessedCount());
        } finally {
            release.countDown();
            manager.destroy();
        }
        verify(global).unlock();
        verify(owner).unlock();
    }

    @Test
    void shutdownWaitsForAlreadySubmittedWorkers() throws Exception {
        TagClipBatchTaskManager manager = new TagClipBatchTaskManager();
        CountDownLatch entered = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        CompletableFuture<Integer> work = manager.matchAsync(() -> {
            entered.countDown();
            try {
                release.await();
                return 1;
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new IllegalStateException(e);
            }
        });
        assertTrue(entered.await(5, TimeUnit.SECONDS));
        CompletableFuture<Void> destroy = CompletableFuture.runAsync(manager::destroy);
        try {
            assertThrows(java.util.concurrent.TimeoutException.class, () -> destroy.get(100, TimeUnit.MILLISECONDS));
            assertFalse(work.isDone());
        } finally {
            release.countDown();
        }
        destroy.get(5, TimeUnit.SECONDS);
        assertEquals(1, work.join());
    }

    @Test
    void unlockFailureDoesNotOverwriteSuccessfulResult() throws Exception {
        RedissonClient redis = mock(RedissonClient.class);
        RLock lock = mock(RLock.class);
        when(redis.getLock(anyString())).thenReturn(lock);
        when(lock.tryLock(30L, TimeUnit.SECONDS)).thenReturn(true);
        when(lock.isHeldByCurrentThread()).thenReturn(true);
        doThrow(new IllegalStateException("redis unavailable")).when(lock).unlock();
        TagClipMatchLockManager manager = new TagClipMatchLockManager();
        ReflectionTestUtils.setField(manager, "redissonClient", redis);
        assertEquals(2, manager.execute("clip-1", () -> 2));
    }

    @Test
    void clusterBusyIsRejectedBeforeSubmitting() {
        RedissonClient redis = mock(RedissonClient.class);
        RLock lock = mock(RLock.class);
        when(redis.getLock(anyString())).thenReturn(lock);
        when(lock.isLocked()).thenReturn(true);
        TagClipBatchTaskManager manager = new TagClipBatchTaskManager();
        ReflectionTestUtils.setField(manager, "redissonClient", redis);
        try {
            assertThrows(ServiceException.class, () -> manager.submit(task -> fail("must not execute")));
        } finally {
            manager.destroy();
        }
    }

    @Test
    void clipLockReleasesAfterActionFailsAndDoesNotRunActionWhenBusy() throws Exception {
        RedissonClient redis = mock(RedissonClient.class);
        RLock lock = mock(RLock.class);
        when(redis.getLock(anyString())).thenReturn(lock);
        when(lock.tryLock(30L, TimeUnit.SECONDS)).thenReturn(true, false);
        when(lock.isHeldByCurrentThread()).thenReturn(true);
        TagClipMatchLockManager manager = new TagClipMatchLockManager();
        ReflectionTestUtils.setField(manager, "redissonClient", redis);
        assertThrows(IllegalStateException.class, () -> manager.execute("clip-1", () -> { throw new IllegalStateException("failure"); }));
        verify(lock).unlock();
        assertThrows(ServiceException.class, () -> manager.execute("clip-1", () -> { fail("must not execute"); return null; }));
        verify(lock, times(1)).unlock();
    }
}

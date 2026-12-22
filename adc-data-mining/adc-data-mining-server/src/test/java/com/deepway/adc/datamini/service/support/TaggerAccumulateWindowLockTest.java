package com.deepway.adc.datamini.service.support;

import com.deepway.adc.datamini.service.dto.tagger.TaggerWindowLockTimeoutException;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;

import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 攒批窗口锁单元测试（强锁语义：获取失败自旋重试直至成功 / 总时限耗尽抛瞬态超时异常）
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class TaggerAccumulateWindowLockTest {

    @Mock
    private RedissonClient redissonClient;
    @Mock
    private RLock lock;

    private TaggerAccumulateWindowLock newLock(long deadlineMs) {
        when(redissonClient.getLock(eq(TaggerAccumulateWindowLock.LOCK_KEY))).thenReturn(lock);
        // 持锁判定打桩：mock 默认 false 会导致 finally 跳过 unlock
        when(lock.isHeldByCurrentThread()).thenReturn(true);
        return new TaggerAccumulateWindowLock(redissonClient, deadlineMs);
    }

    @Test
    void 首次获锁成功_执行动作并释放锁() throws Exception {
        when(lock.tryLock(anyLong(), anyLong(), any(TimeUnit.class))).thenReturn(true);
        TaggerAccumulateWindowLock windowLock = newLock(1_000);

        String result = windowLock.executeLocked(() -> "ok");

        assertEquals("ok", result);
        verify(lock, times(1)).tryLock(anyLong(), anyLong(), any(TimeUnit.class));
        verify(lock).unlock();
    }

    @Test
    void 强锁失败_自旋重试直至成功() throws Exception {
        when(lock.tryLock(anyLong(), anyLong(), any(TimeUnit.class))).thenReturn(false, false, true);
        TaggerAccumulateWindowLock windowLock = newLock(10_000);

        AtomicInteger runs = new AtomicInteger();
        windowLock.executeLocked((Runnable) runs::incrementAndGet);

        assertEquals(1, runs.get());
        verify(lock, times(3)).tryLock(anyLong(), anyLong(), any(TimeUnit.class));
        verify(lock).unlock();
    }

    @Test
    void 强锁重试耗尽_抛瞬态超时异常() throws Exception {
        when(lock.tryLock(anyLong(), anyLong(), any(TimeUnit.class))).thenReturn(false);
        TaggerAccumulateWindowLock windowLock = newLock(100);

        assertThrows(TaggerWindowLockTimeoutException.class,
                () -> windowLock.executeLocked(() -> "x"));
        verify(lock, atLeastOnce()).tryLock(anyLong(), anyLong(), any(TimeUnit.class));
        // 未曾持锁，不应误释放
        verify(lock, times(0)).unlock();
    }

    @Test
    void 业务异常_锁仍保证释放() throws Exception {
        when(lock.tryLock(anyLong(), anyLong(), any(TimeUnit.class))).thenReturn(true);
        TaggerAccumulateWindowLock windowLock = newLock(1_000);

        assertThrows(IllegalStateException.class, () -> windowLock.executeLocked(() -> {
            throw new IllegalStateException("boom");
        }));

        verify(lock).unlock();
    }
}

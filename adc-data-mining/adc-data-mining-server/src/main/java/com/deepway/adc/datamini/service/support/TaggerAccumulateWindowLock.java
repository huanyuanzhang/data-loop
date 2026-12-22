package com.deepway.adc.datamini.service.support;

import com.deepway.adc.datamini.service.dto.tagger.TaggerWindowLockTimeoutException;
import com.deepway.adc.datamini.service.tagger.RealtimeGapService;
import com.deepway.adc.datamini.service.tagger.TaggerDispatchService;
import com.deepway.adc.datamini.service.tagger.TaggerGapLedgerService;
import lombok.extern.slf4j.Slf4j;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;

/**
 * 攒批窗口分布式锁（设计文档 §5.3 并发防护的窗口互斥）。
 * <p>
 * 全局同时至多一个 READY 攒批实例（部分唯一索引 uk_tagging_task_open_realtime），
 * 缺口归入与关窗发起共用一把全局锁互斥，保证不变量：
 * <b>任何已提交认领的缺口，要么在关窗快照中随本批发起，要么改投后续新实例，不存在滞留已关实例的孤儿缺口</b>：
 * <ul>
 *   <li>归入侧（{@link RealtimeGapService} → {@link TaggerGapLedgerService#claimIntoOpenTask}）：
 *       锁内独立事务完成认领，提交先于锁释放——关窗方的锁内快照必含全部已认领缺口</li>
 *   <li>关窗侧（{@link TaggerDispatchService}）：锁内完成关窗提交 + 批快照后即释放锁，
 *       平台调用不持锁（归入不被发起耗时阻塞）；关窗独立提交后 claim 的 EXISTS(READY) 守卫
 *       即刻生效，后续归入自动改投新建实例</li>
 * </ul>
 * 强锁语义：获取失败不跳过而是自旋重试直至拿到，总时限耗尽抛 {@link TaggerWindowLockTimeoutException}
 * （消费重投 / 调度下轮重试闭环）。锁实现参考 {@link com.deepway.adc.datamini.framework.scheduling.aop.ScheduledTaskLockAspect}。
 */
@Slf4j
@Component
public class TaggerAccumulateWindowLock {

    /** 全局窗口锁键：归入认领与关窗发起互斥（§5.3） */
    public static final String LOCK_KEY = "lock:tagger:accumulate-window";

    /** 单次 tryLock 等待时间（毫秒）：失败快速返回进入下一轮强锁重试 */
    private static final long LOCK_WAIT_MS = 200;
    /** 锁自动释放时间（秒）：持锁段仅为毫秒级 DB 操作，租期取秒级防 GC / 网络抖动死锁 */
    private static final long LOCK_LEASE_SECONDS = 30;
    /** 强锁重试总时限（毫秒）：耗尽视为瞬态故障抛超时异常，由调用方的重试闭环接管 */
    private static final long LOCK_DEADLINE_MS = 10_000;

    private final RedissonClient redissonClient;
    private final long lockDeadlineMs;

    /** 类存在多个构造函数，@Component 实例化时需 @Autowired 显式指定注入入口 */
    @Autowired
    public TaggerAccumulateWindowLock(RedissonClient redissonClient) {
        this(redissonClient, LOCK_DEADLINE_MS);
    }

    /** 测试用：可注入强锁总时限 */
    TaggerAccumulateWindowLock(RedissonClient redissonClient, long lockDeadlineMs) {
        this.redissonClient = redissonClient;
        this.lockDeadlineMs = lockDeadlineMs;
    }

    /** 窗口锁内执行并返回结果（强锁重试；action 内的事务提交先于锁释放） */
    public <T> T executeLocked(Supplier<T> action) {
        RLock lock = redissonClient.getLock(LOCK_KEY);
        long deadline = System.currentTimeMillis() + lockDeadlineMs;
        boolean locked = false;
        try {
            while (!locked) {
                locked = tryLock(lock);
                if (!locked && System.currentTimeMillis() > deadline) {
                    throw new TaggerWindowLockTimeoutException(
                            "攒批窗口锁获取超时（强锁重试耗尽 " + lockDeadlineMs + "ms）");
                }
            }
            return action.get();
        } finally {
            if (locked && lock.isHeldByCurrentThread()) {
                lock.unlock();
            }
        }
    }

    /** 窗口锁内执行（强锁重试） */
    public void executeLocked(Runnable action) {
        executeLocked(() -> {
            action.run();
            return null;
        });
    }

    private boolean tryLock(RLock lock) {
        try {
            return lock.tryLock(LOCK_WAIT_MS, TimeUnit.SECONDS.toMillis(LOCK_LEASE_SECONDS), TimeUnit.MILLISECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("攒批窗口锁获取被中断", e);
        }
    }
}

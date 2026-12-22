package com.deepway.adc.data.management.service.clip;

import cn.hutool.core.thread.ThreadFactoryBuilder;
import com.deepway.adc.data.management.controller.admin.clip.vo.ClipFrameBackfillReqVO;
import com.deepway.adc.data.management.controller.admin.clip.vo.ClipFrameBackfillRespVO;
import com.deepway.adc.data.management.dal.dataobject.clip.ClipDO;
import com.deepway.adc.data.management.dal.redis.RedisKeyConstants;
import com.deepway.adc.data.management.enums.clip.ClipFrameBackfillResultEnum;
import com.deepway.adc.data.management.repository.clip.ClipBackfillRepository;
import com.deepway.adc.framework.tenant.core.context.TenantContextHolder;
import com.deepway.adc.framework.tenant.core.util.TenantUtils;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
import org.springframework.core.task.TaskRejectedException;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.StringJoiner;
import java.util.concurrent.Executor;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.LongAdder;

/**
 * CLIP 帧索引历史刷数 Service 实现。
 *
 * <p>执行模型：HTTP 线程只做「查总数 + 起任务」，编排跑在单线程的 clipFrameBackfillExecutor 上，
 * 真正的下载与写库跑在按 concurrency 现建的临时线程池上，跑完即销毁。两层都是全局互斥——
 * Redis 锁保证多副本下同一时刻只有一个批次，单线程编排池保证同副本内不会排第二个批次。</p>
 *
 * <p>取数用 id 游标而不是 OFFSET：全量几万行时 OFFSET 越翻越慢，且刷数期间并发写入会让 OFFSET 漏行或重行。
 * 读 dm_clip 必须忽略租户（要跨租户全量扫），写 dm_clip_frame 必须按每条 CLIP 自己的 tenant_id 切上下文，
 * 两者分处不同线程，绝不能把「忽略租户」带进写库线程，否则插入的 tenant_id 会错。</p>
 */
@Service
@Slf4j
public class ClipFrameBackfillServiceImpl implements ClipFrameBackfillService {

    /** 不传并发度时的默认线程数：单条主要耗在下载 index.json（约 3.6MB，实测约 0.5s），4 并发对 BOS 与库都很温和。 */
    private static final int DEFAULT_CONCURRENCY = 4;
    /** 游标分页单批条数：只取 5 个窄列，200 条一批的内存与单次查询耗时都可忽略。 */
    private static final int CURSOR_BATCH_SIZE = 200;
    /** 待处理任务的有界队列容量：配合 CallerRunsPolicy 形成背压，队列满了就由编排线程自己处理一条，不会无限堆积。 */
    private static final int WORK_QUEUE_CAPACITY = 200;
    /** 每处理多少条打一次进度日志。 */
    private static final int PROGRESS_LOG_STEP = 100;
    /** 等待工作线程池收尾的单轮超时；全量刷数可能跑几小时，所以是循环等待而不是等一次就放弃。 */
    private static final long AWAIT_TERMINATION_MINUTES = 10L;
    /** 批次号时间格式，同时用作日志追踪标识。 */
    private static final DateTimeFormatter BATCH_NO_FORMATTER = DateTimeFormatter.ofPattern("yyyyMMddHHmmss");
    /** 工作线程名前缀。 */
    private static final String WORKER_THREAD_NAME_PREFIX = "clip-frame-worker-";
    /** limit 为空时表示全量，用一个不会被 remaining 判断误伤的上界。 */
    private static final long UNLIMITED = Long.MAX_VALUE;

    @Resource
    private ClipBackfillRepository clipBackfillRepository;
    @Resource
    private ClipFrameService clipFrameService;
    @Resource
    private RedissonClient redissonClient;
    @Resource
    private Executor clipFrameBackfillExecutor;

    @Override
    public ClipFrameBackfillRespVO startBackfill(ClipFrameBackfillReqVO reqVO) {
        Integer limit = reqVO == null ? null : reqVO.getLimit();
        int concurrency = reqVO == null || reqVO.getConcurrency() == null ? DEFAULT_CONCURRENCY : reqVO.getConcurrency();
        ClipFrameBackfillRespVO respVO = new ClipFrameBackfillRespVO();
        respVO.setLimit(limit);
        respVO.setConcurrency(concurrency);

        // executeIgnore 有 Runnable 与 Callable 两个重载，写成带 return 的块 lambda 才能确定选中 Callable 那个。
        long totalCount = TenantUtils.executeIgnore(() -> {
            return clipBackfillRepository.countStandardized();
        });
        respVO.setTotalCount(totalCount);
        if (totalCount <= 0) {
            respVO.setStarted(false);
            respVO.setMessage("dm_clip 里没有 process_status = STANDARDIZED 的数据，无需刷数");
            return respVO;
        }
        // 锁在这里只做「有没有人在跑」的预检，真正的加锁在编排线程里做：Redisson 锁必须由加锁的同一个线程释放。
        if (redissonClient.getLock(RedisKeyConstants.LOCK_CLIP_FRAME_BACKFILL).isLocked()) {
            respVO.setStarted(false);
            respVO.setMessage("已有一个刷数批次在执行中，等它跑完再触发");
            return respVO;
        }
        String batchNo = LocalDateTime.now().format(BATCH_NO_FORMATTER);
        try {
            clipFrameBackfillExecutor.execute(() -> runBackfill(batchNo, limit, concurrency));
        } catch (TaskRejectedException e) {
            log.warn("[startBackfill] 编排线程正忙，本次触发被拒，batchNo={}", batchNo);
            respVO.setStarted(false);
            respVO.setMessage("已有一个刷数批次在执行中，等它跑完再触发");
            return respVO;
        }
        long planned = limit == null ? totalCount : Math.min(limit, totalCount);
        log.info("[startBackfill] 刷数任务已启动，batchNo={}, 待处理={}, 已标准化总数={}, 并发={}", batchNo, planned, totalCount, concurrency);
        respVO.setStarted(true);
        respVO.setMessage("刷数任务已启动，本次处理 " + planned + " 条（并发 " + concurrency + "），逐条结果与汇总看服务日志，关键字 batchNo=" + batchNo);
        return respVO;
    }

    /** 编排线程入口：先抢全局锁，抢不到说明别的副本在跑，直接退出。Redisson 的无参 tryLock 不阻塞也不抛中断，靠看门狗续期，进程挂了锁自动释放。 */
    private void runBackfill(String batchNo, Integer limit, int concurrency) {
        RLock lock = redissonClient.getLock(RedisKeyConstants.LOCK_CLIP_FRAME_BACKFILL);
        boolean locked = false;
        try {
            locked = lock.tryLock();
            if (!locked) {
                log.warn("[runBackfill] 未抢到刷数锁，已有批次在执行，本次退出，batchNo={}", batchNo);
                return;
            }
            doBackfill(batchNo, limit, concurrency);
        } catch (Exception e) {
            log.error("[runBackfill] 刷数编排异常终止，batchNo={}", batchNo, e);
        } finally {
            if (locked && lock.isHeldByCurrentThread()) {
                lock.unlock();
            }
        }
    }

    /** 游标翻页取数 + 并发处理 + 收尾汇总。 */
    private void doBackfill(String batchNo, Integer limit, int concurrency) {
        long startMillis = System.currentTimeMillis();
        long remaining = limit == null ? UNLIMITED : limit;
        Map<ClipFrameBackfillResultEnum, LongAdder> counters = newCounters();
        AtomicLong processed = new AtomicLong();
        ThreadPoolExecutor workerPool = new ThreadPoolExecutor(concurrency, concurrency, 0L, TimeUnit.MILLISECONDS, new LinkedBlockingQueue<>(WORK_QUEUE_CAPACITY), ThreadFactoryBuilder.create().setNamePrefix(WORKER_THREAD_NAME_PREFIX).build(), new ThreadPoolExecutor.CallerRunsPolicy());
        try {
            Long cursorId = null;
            while (remaining > 0) {
                int batchSize = (int) Math.min(CURSOR_BATCH_SIZE, remaining);
                // 取数在这一行内完成并返回普通 List，忽略租户的作用域到此结束，不会漏进下面提交的工作线程。
                List<ClipDO> clips = selectStandardizedCursor(cursorId, batchSize);
                if (clips.isEmpty()) {
                    break;
                }
                for (ClipDO clip : clips) {
                    workerPool.execute(() -> handleOneClip(clip, batchNo, counters, processed));
                }
                cursorId = clips.get(clips.size() - 1).getId();
                remaining -= clips.size();
                log.info("[doBackfill] 已提交一批，batchNo={}, 本批={}, 游标id={}, 累计提交={}", batchNo, clips.size(), cursorId, processed.get());
            }
        } finally {
            workerPool.shutdown();
            awaitWorkers(workerPool, batchNo);
            log.info("[doBackfill] 刷数结束，batchNo={}, 共处理={}, 耗时={}ms, 结果分布={}", batchNo, processed.get(), System.currentTimeMillis() - startMillis, formatCounters(counters));
        }
    }

    /** 跨租户游标取一批已标准化的 CLIP。 */
    private List<ClipDO> selectStandardizedCursor(Long cursorId, int batchSize) {
        return TenantUtils.executeIgnore(() -> {
            return clipBackfillRepository.selectStandardizedCursor(cursorId, batchSize);
        });
    }

    /**
     * 处理一条 CLIP：切到它自己的租户再写库，跑完清空上下文。
     *
     * <p>工作线程是复用的，TenantContextHolder 又是 ThreadLocal，所以这里必须显式 setIgnore(false) + setTenantId，
     * 并在 finally 里 clear：漏掉任何一步，下一条数据就会带着上一条的租户写库。</p>
     */
    private void handleOneClip(ClipDO clip, String batchNo, Map<ClipFrameBackfillResultEnum, LongAdder> counters, AtomicLong processed) {
        ClipFrameBackfillResultEnum result;
        try {
            TenantContextHolder.setIgnore(false);
            if (clip.getTenantId() == null) {
                log.warn("[handleOneClip] dm_clip 行没有 tenant_id，无法确定归属租户，跳过，batchNo={}, clipId={}, clipNo={}", batchNo, clip.getId(), clip.getClipNo());
                result = ClipFrameBackfillResultEnum.TENANT_MISSING;
            } else if (!StringUtils.hasText(clip.getClipNo())) {
                log.warn("[handleOneClip] dm_clip 行没有 clip_no，落库没有定位键，跳过，batchNo={}, clipId={}", batchNo, clip.getId());
                result = ClipFrameBackfillResultEnum.CLIP_NO_MISSING;
            } else {
                TenantContextHolder.setTenantId(clip.getTenantId());
                result = clipFrameService.backfillClipFrames(clip.getClipNo(), clip.getClipPath(), clip.getStandardizationVersion(), batchNo);
            }
        } catch (Exception e) {
            log.error("[handleOneClip] 单条刷数失败，继续下一条，batchNo={}, clipId={}, clipNo={}", batchNo, clip.getId(), clip.getClipNo(), e);
            result = ClipFrameBackfillResultEnum.FAILED;
        } finally {
            TenantContextHolder.clear();
        }
        counters.get(result).increment();
        long done = processed.incrementAndGet();
        if (done % PROGRESS_LOG_STEP == 0) {
            log.info("[handleOneClip] 刷数进度，batchNo={}, 已处理={}, 当前分布={}", batchNo, done, formatCounters(counters));
        }
    }

    /** 全量刷数可能跑几小时，循环等待而不是等一次就放弃；每轮打一条日志证明还活着。 */
    private void awaitWorkers(ThreadPoolExecutor workerPool, String batchNo) {
        try {
            while (!workerPool.awaitTermination(AWAIT_TERMINATION_MINUTES, TimeUnit.MINUTES)) {
                log.info("[awaitWorkers] 工作线程仍在收尾，继续等待，batchNo={}, 未完成线程数={}", batchNo, workerPool.getActiveCount());
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            workerPool.shutdownNow();
            log.error("[awaitWorkers] 等待工作线程被中断，已强制关闭，batchNo={}", batchNo, e);
        }
    }

    /** 预置全部枚举键，运行期只 increment 不再 put，多线程读 EnumMap 才安全。 */
    private Map<ClipFrameBackfillResultEnum, LongAdder> newCounters() {
        Map<ClipFrameBackfillResultEnum, LongAdder> counters = new EnumMap<>(ClipFrameBackfillResultEnum.class);
        for (ClipFrameBackfillResultEnum result : ClipFrameBackfillResultEnum.values()) {
            counters.put(result, new LongAdder());
        }
        return counters;
    }

    /** 只打非零项，避免汇总日志被一堆 0 淹没。 */
    private String formatCounters(Map<ClipFrameBackfillResultEnum, LongAdder> counters) {
        StringJoiner joiner = new StringJoiner(", ");
        counters.forEach((result, counter) -> {
            long count = counter.sum();
            if (count > 0) {
                joiner.add(result.getResult() + "=" + count);
            }
        });
        return joiner.length() == 0 ? "无" : joiner.toString();
    }
}

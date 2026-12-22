package com.deepway.adc.datamini.job;

import com.deepway.adc.datamini.service.tagger.TaggerBackfillTaskService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 统一失败重跑调度器（RETRY 调度轮接管 FAILED 域 + 超时，默认 30 分钟）。
 * <p>
 * 每 tagger 一轮：版本不符滞留 FAILED 行批删（数仓每日全量重刷承接）→ 挂终态任务的滞留行释放执行权 →
 * 扫一页版本=当前 ACTIVE 且 fail_count 未达上限的 FAILED 行认领进新 RETRY 任务直接发起。
 * 超时结算已改「释放 + 置 FAILED」，超时项同走本域；fail_count 达上限行不自动重试，转人工处理。
 * <p>
 * 多实例分布式限流由 {@code ScheduledTaskLockAspect} 保障——同一时刻仅一个实例执行，
 * 谁抢到 Redisson 锁谁运行（D-08 多实例限速最终选择）。
 */
@Slf4j
@Component
@RequiredArgsConstructor
@ConditionalOnProperty(name = "dataclip.tagger-management.retry-scheduler.enabled",
        havingValue = "true", matchIfMissing = true)
public class TaggerRetryDispatchScheduler {

    private final TaggerBackfillTaskService backfillTaskService;

    @Scheduled(fixedDelayString = "${dataclip.tagger-management.retry-scheduler.fixed-delay:1800000}")
    public void retry() {
        try {
            backfillTaskService.dispatchFailedRetryOnce();
        } catch (Exception e) {
            log.error("[TaggerRetryDispatchScheduler] 统一失败重跑执行失败", e);
        }
    }
}

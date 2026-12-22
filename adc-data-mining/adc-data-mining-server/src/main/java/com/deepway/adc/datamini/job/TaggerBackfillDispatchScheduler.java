package com.deepway.adc.datamini.job;

import com.deepway.adc.datamini.config.TaggerProperties;
import com.deepway.adc.datamini.dal.dataobject.TaggerTaggingTaskDO;
import com.deepway.adc.datamini.service.tagger.TaggerBackfillTaskService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.util.List;

/**
 * 补扫作业发起调度器（D-04 游标扫描单次发起 + D-08 统一入口限速）。
 * <p>
 * 每周期取 RUNNING 作业行（按 id 升序 = 等待时间从长到短，D-08 最长等待优先），逐个在
 * 「任务子预算」与「全局请求速率预算」双约束下推进 {@link TaggerBackfillTaskService#scanAndDispatchOnce}——
 * <ul>
 *   <li>子预算先过滤：每个作业单周期最多发起 rate_limit（缺省 defaultTaskPagesPerCycle）页；</li>
 *   <li>全局速率：单周期全部作业合计发起页数不超过 globalPagesPerCycle（页数/周期 ≈ 请求速率）；</li>
 *   <li>REALTIME 不在此列（分层，实时天然优先，D-08 最终选择 1）。</li>
 * </ul>
 * 本轮为单实例速率基线；多实例分布式限流由 {@code ScheduledTaskLockAspect} 保障——
 * 每个调度周期多实例竞争 Redisson 分布式锁（tryLock(0, 55s)），谁抢到谁运行，
 * 天然保证同一时刻仅一个实例执行发起调度（D-08 多实例限速最终选择）。
 */
@Slf4j
@Component
@RequiredArgsConstructor
@ConditionalOnProperty(name = "dataclip.tagger-management.backfill-scheduler.enabled",
        havingValue = "true", matchIfMissing = true)
public class TaggerBackfillDispatchScheduler {

    private final TaggerBackfillTaskService backfillTaskService;
    private final TaggerProperties taggerProperties;

    @Scheduled(fixedDelayString = "${dataclip.tagger-management.backfill-scheduler.fixed-delay:600000}")
    public void dispatch() {
        TaggerProperties.BackfillScheduler cfg = taggerProperties.getBackfillScheduler();
        List<TaggerTaggingTaskDO> runningJobs = backfillTaskService.listRunningJobs(cfg.getMaxRunningJobs());
        if (runningJobs.isEmpty()) {
            return;
        }
        int globalRemaining = cfg.getGlobalPagesPerCycle();
        for (TaggerTaggingTaskDO job : runningJobs) {
            if (globalRemaining <= 0) {
                // 全局速率预算耗尽：其余作业等待时间继续累计，下一周期额度恢复后自然获得高优先级（D-08）
                break;
            }
            int taskBudget = job.getRateLimit() != null ? job.getRateLimit() : cfg.getDefaultTaskPagesPerCycle();
            int pages = 0;
            while (pages < taskBudget && globalRemaining > 0) {
                boolean worked;
                try {
                    worked = backfillTaskService.scanAndDispatchOnce(job.getId());
                } catch (Exception e) {
                    // 单作业单页失败不影响其余作业；缺口/游标保留，下轮重试
                    log.error("[TaggerBackfillDispatchScheduler] 作业发起失败, taskId={}", job.getId(), e);
                    break;
                }
                if (!worked) {
                    // 本作业本轮无更多可发起（页空 / 已完成 / 已终结）
                    break;
                }
                pages++;
                globalRemaining--;
            }
        }
    }
}

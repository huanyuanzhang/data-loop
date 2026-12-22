package com.deepway.adc.datamini.job;

import com.deepway.adc.datamini.config.MiningTaskProperties;
import com.deepway.adc.datamini.service.MiningTaskSchedulerService;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 相对时间任务每日自动续跑调度器（每日 02:00，可配置）
 * <p>
 * 只负责开关判断、调用 {@link MiningTaskSchedulerService} 与兜底记日志。
 * <p>
 * 相对时间任务（创建时 daily_rerun 标记为 TRUE，如近 7 天）创建后立即执行一轮，此后每日 02:00
 * 自动开启新一轮：扫描 daily_rerun=TRUE 的 SUCCESS/FAILED 任务 → 复用 rerun CAS（轮次 +1 置 PENDING），
 * 由派发调度器（5 秒扫描）随即派发执行；执行时以轮次行 startTime（当日派发时刻）为终点
 * 重新物化近 N 天范围 —— 实现「每次定时执行时按执行当日为终点查询近 N 日数据」（滚动窗口，
 * 详见 {@code DtRangeResolver.materialize}）。
 * <p>
 * PENDING/RUNNING 任务被 rerun 的 {@code WHERE status IN ('SUCCESS','FAILED')} 天然跳过；
 * FAILED 任务同样续跑（滚动窗口漏跑一天即永久缺失该天数据）；
 * 多实例安全由 {@code ScheduledTaskLockAspect} 分布式锁（切点覆盖本包）+ rerun CAS 双重保证。
 */
@Slf4j
@Component
public class MiningTaskDailyRerunJob {

    @Resource
    private MiningTaskSchedulerService miningTaskSchedulerService;
    @Resource
    private MiningTaskProperties miningTaskProperties;

    /**
     * 每日 02:00 自动续跑（cron 可配置，默认 {@code 0 0 2 * * ?}）
     */
    @Scheduled(cron = "${dataclip.mining-task.scheduler.daily-rerun-cron:0 0 2 * * ?}")
    public void rerunRelativeTasks() {
        if (!miningTaskProperties.getScheduler().isDailyRerunEnabled()) {
            return;
        }
        try {
            miningTaskSchedulerService.rerunRelativeTasks();
        } catch (Exception e) {
            // 单次扫描兜底：不影响下个周期
            log.error("[mining-task][每日续跑] 扫描异常", e);
        }
    }

}

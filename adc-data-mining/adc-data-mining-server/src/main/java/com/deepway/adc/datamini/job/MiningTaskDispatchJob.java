package com.deepway.adc.datamini.job;

import com.deepway.adc.datamini.config.MiningTaskProperties;
import com.deepway.adc.datamini.service.MiningTaskSchedulerService;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 挖掘任务定时派发调度器（4.1.1，D10）
 * <p>
 * 只负责开关判断、调用 {@link MiningTaskSchedulerService} 与兜底记日志：定时扫描 PENDING 任务派发执行，
 * 同周期执行看护回收（C11 必需项）。派发 CAS、失败补偿、看护回收的业务逻辑都在 Service 里。
 * <p>
 * ⚠️ 正确性不寄托于分布式锁：本方法由 {@code @Scheduled} 触发，已被
 * {@code ScheduledTaskLockAspect} 切面拦截加锁（M0 已扩展切点至本包），锁仅作多节点降噪；
 * 防重复派发的唯一屏障是派发 CAS（PENDING → RUNNING）。
 */
@Slf4j
@Component
public class MiningTaskDispatchJob {

    @Resource
    private MiningTaskSchedulerService miningTaskSchedulerService;
    @Resource
    private MiningTaskProperties miningTaskProperties;

    /**
     * 扫描派发（fixedDelay：任务从创建到首条消息的最长等待 = 一个扫描周期，可配置）
     */
    @Scheduled(fixedDelayString = "${dataclip.mining-task.scheduler.fixed-delay:5000}")
    public void scanPendingTasks() {
        if (!miningTaskProperties.getScheduler().isEnabled()) {
            return;
        }
        try {
            miningTaskSchedulerService.dispatchRound();
            miningTaskSchedulerService.guardStaleRounds();
        } catch (Exception e) {
            // 单次扫描兜底：任一任务异常不影响本轮其余派发（逐任务已各自 try-catch，此处为最后防线）
            log.error("[mining-task][派发扫描] 异常", e);
        }
    }

}

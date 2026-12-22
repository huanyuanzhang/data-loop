package com.deepway.adc.datamini.service.impl;

import com.deepway.adc.datamini.config.MiningTaskProperties;
import com.deepway.adc.datamini.dal.dataobject.MiningTaskDO;
import com.deepway.adc.datamini.dal.dataobject.MiningTaskRoundDO;
import com.deepway.adc.datamini.enums.MiningTaskTriggerTypeEnum;
import com.deepway.adc.datamini.mq.producer.MiningTaskProducer;
import com.deepway.adc.datamini.repository.MiningTaskRepository;
import com.deepway.adc.datamini.repository.MiningTaskRoundRepository;
import com.deepway.adc.datamini.service.MiningTaskDispatchService;
import com.deepway.adc.datamini.service.MiningTaskSchedulerService;
import com.deepway.adc.datamini.service.support.MiningTaskExecutor;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.validation.annotation.Validated;

import java.util.List;

/**
 * 挖掘任务调度编排实现（4.1.1 步骤 0/2~7 + H18 每日续跑）。
 */
@Slf4j
@Service
@Validated
public class MiningTaskSchedulerServiceImpl implements MiningTaskSchedulerService {

    @Resource
    private MiningTaskRepository miningTaskRepository;
    @Resource
    private MiningTaskRoundRepository miningTaskRoundRepository;
    @Resource
    private MiningTaskDispatchService miningTaskDispatchService;
    @Resource
    private MiningTaskProducer miningTaskProducer;
    @Resource
    private MiningTaskExecutor miningTaskExecutor;
    @Resource
    private MiningTaskProperties miningTaskProperties;

    @Override
    public void dispatchRound() {
        int quota = computeQuota();
        if (quota <= 0) {
            return;
        }
        List<MiningTaskDO> pendings = miningTaskRepository.selectPendingForDispatch(Math.min(miningTaskProperties.getScheduler().getBatchSize(), quota));
        for (MiningTaskDO task : pendings) {
            try {
                // 当前走 MQ 链式路径；切到直连执行（不走 MQ）只需改调 dispatchOneDirect(task)
//                dispatchOneDirect(task);
                dispatchOne(task);
            } catch (Exception e) {
                // 单任务异常（如补偿 SQL 失败）不阻断本轮其余任务
                log.error("[mining-task][派发] taskId={} roundNo={} 异常", task.getId(), task.getTotalRounds(), e);
            }
        }
    }

    /**
     * 派发单个任务（直连模式，4.1.1 步骤 2~6 变体）：CAS + 轮次行 → 直接遍历执行全部页，不走 MQ；
     * 当前启用的是 MQ 路径 {@link #dispatchOne}，切回直连时仅需恢复 {@link #dispatchRound} 中的调用。
     */
    private void dispatchOneDirect(MiningTaskDO task) {
        // 2+3. CAS 置 RUNNING + 同事务插轮次行（D6）；影响行数 0 → 其他节点/上轮已派发，跳过
        if (!miningTaskDispatchService.dispatch(task.getId(), task.getTotalRounds())) {
            log.debug("[mining-task][派发] taskId={} CAS 失败（已被派发），跳过", task.getId());
            return;
        }
        // 4'. 事务提交后直接执行全部页（替代发首条消息；任务内确定性/重试耗尽失败已由执行器置 FAILED，不抛）
        boolean finished;
        try {
            finished = miningTaskExecutor.executeAllPages(task);
        } catch (Exception e) {
            // 5'. 意外异常（落库/收尾 SQL 故障）→ 补偿：置回 PENDING + 失败计数 +1；超限置 FAILED（C11）
            compensate(task.getId(), "直连执行异常: " + e.getMessage());
            return;
        }
        if (!finished) {
            // 失败收尾（FAILED）已由执行器落库，无待补偿状态，仅留日志
            log.error("[mining-task][直连执行失败] taskId={} roundNo={} 已置 FAILED", task.getId(), task.getTotalRounds());
            return;
        }
        // 6. 执行成功收尾 → 清零失败计数（H11）
        miningTaskRepository.clearDispatchFail(task.getId());
        log.info("[mining-task][派发成功] taskId={} roundNo={} triggerType={}", task.getId(), task.getTotalRounds(), MiningTaskTriggerTypeEnum.ofRound(task.getTotalRounds()).getValue());
    }

    /**
     * 派发单个任务（4.1.1 步骤 2~6）
     */
    private void dispatchOne(MiningTaskDO task) {
        // 2+3. CAS 置 RUNNING + 同事务插轮次行（D6）；影响行数 0 → 其他节点/上轮已派发，跳过
        if (!miningTaskDispatchService.dispatch(task.getId(), task.getTotalRounds())) {
            log.debug("[mining-task][派发] taskId={} CAS 失败（已被派发），跳过", task.getId());
            return;
        }
        // 4. 事务提交后发首条消息
        String triggerType = MiningTaskTriggerTypeEnum.ofRound(task.getTotalRounds()).getValue();
        try {
            miningTaskProducer.sendFirst(task.getId(), task.getTotalRounds(), triggerType);
        } catch (Exception e) {
            // 5. 发送失败 → 补偿：置回 PENDING + 失败计数 +1；超限置 FAILED（C11）
            compensate(task.getId(), "首条消息发送失败: " + e.getMessage());
            return;
        }
        // 6. 发送成功 → 清零失败计数（H11）
        miningTaskRepository.clearDispatchFail(task.getId());
        log.info("[mining-task][派发成功] taskId={} roundNo={} triggerType={}", task.getId(), task.getTotalRounds(), triggerType);
    }

    /**
     * 派发失败补偿（4.1.1 步骤 6）：置回 PENDING 自增失败计数；超过 max-dispatch-fail → FAILED
     */
    private void compensate(Long taskId, String error) {
        miningTaskRepository.compensateDispatchFail(taskId, error);
        MiningTaskDO fresh = miningTaskRepository.selectById(taskId);
        if (fresh != null && fresh.getDispatchFailCount() >= miningTaskProperties.getScheduler().getMaxDispatchFail()) {
            miningTaskRepository.markDispatchFailed(taskId, "派发失败超限（" + fresh.getDispatchFailCount() + " 次）: " + error);
            log.error("[mining-task][派发失败超限] taskId={} 置 FAILED", taskId);
        } else {
            log.warn("[mining-task][派发失败补偿] taskId={} 已置回 PENDING（第 {} 次）", taskId, fresh == null ? "?" : fresh.getDispatchFailCount());
        }
    }

    /**
     * 并发闸门（C15/D8，4.1.1 步骤 0）：max-concurrent-tasks 未配置（null）→ 本轮额度按 batchSize；
     * 已配置 → 剩余额度 = max-concurrent-tasks - 当前 RUNNING 数（多节点天然生效，限流点在派发端）
     */
    private int computeQuota() {
        Integer maxConcurrent = miningTaskProperties.getMaxConcurrentTasks();
        if (maxConcurrent == null) {
            return miningTaskProperties.getScheduler().getBatchSize();
        }
        long running = miningTaskRepository.countRunning();
        return (int) Math.max(0, maxConcurrent - running);
    }

    @Override
    public void guardStaleRounds() {
        List<MiningTaskRoundDO> stale = miningTaskRoundRepository.selectStaleRounds(miningTaskProperties.getStaleTimeout());
        for (MiningTaskRoundDO round : stale) {
            String reason = "stale timeout: 心跳超时未推进（taskId=" + round.getTaskId() + ", roundNo=" + round.getRoundNo() + "）";
            // 轮次行 CAS（RUNNING → FAILED）幂等；任务行 CAS（RUNNING + 轮次匹配）幂等
            miningTaskRoundRepository.markStaleFailed(round.getTaskId(), round.getRoundNo(), reason);
            miningTaskRepository.finishFailed(round.getTaskId(), round.getRoundNo(), reason);
            log.error("[mining-task][看护回收] taskId={} roundNo={} 心跳超时，任务与轮次置 FAILED", round.getTaskId(), round.getRoundNo());
        }
    }

    @Override
    public void rerunRelativeTasks() {
        List<MiningTaskDO> tasks = miningTaskRepository.selectRelativeForDailyRerun(miningTaskProperties.getScheduler().getDailyRerunLimit());
        for (MiningTaskDO task : tasks) {
            try {
                // rerun CAS：仅 SUCCESS/FAILED 生效（PENDING/RUNNING 影响 0 行，幂等）
                if (miningTaskRepository.rerun(task.getId()) > 0) {
                    log.info("[mining-task][每日续跑] taskId={} 已置 PENDING（轮次 +1，等待派发）", task.getId());
                }
            } catch (Exception e) {
                // 单任务异常不阻断本轮其余续跑
                log.error("[mining-task][每日续跑] taskId={} 异常", task.getId(), e);
            }
        }
    }

}

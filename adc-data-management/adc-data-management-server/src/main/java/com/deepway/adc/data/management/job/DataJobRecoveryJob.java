package com.deepway.adc.data.management.job;

import com.deepway.adc.data.management.job.aop.RunOnEveryNode;
import com.deepway.adc.data.management.service.datajob.config.DataJobProperties;
import com.deepway.adc.data.management.service.datajob.constant.BizConstant;
import com.deepway.adc.data.management.service.datajob.entity.DataJobDO;
import com.deepway.adc.data.management.service.datajob.entity.DataJobReqDO;
import com.deepway.adc.data.management.service.datajob.manager.DataJobHandleManager;
import com.deepway.adc.data.management.service.datajob.manager.DataJobStatusFollowManager;
import com.deepway.adc.data.management.service.datajob.model.JobStatusFollowFactory;
import com.deepway.adc.data.management.service.datajob.enums.ReqJobOrigin;
import com.deepway.adc.data.management.service.datajob.enums.StatusCause;
import com.deepway.adc.data.management.service.datajob.repository.DataJobRepository;
import com.deepway.adc.data.management.service.datajob.repository.DataJobReqRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.util.Date;
import java.util.List;

/**
 * 数据作业状态兜底恢复定时任务。
 * <p>
 * 原方案通过 MQ 延迟消息（watch_dispatch 等）做轮询，若消息丢失或重启时未成功投递，
 * 可能导致 reqJob 长期处于 WAIT/PROGRESS 状态无人处理。本定时任务作为兜底补偿，
 * 周期性扫描超时未推进的记录并补发状态关注消息。
 */
@Slf4j
@Component
@EnableScheduling
@RequiredArgsConstructor
public class DataJobRecoveryJob {

    private final DataJobReqRepository dataJobReqRepository;
    private final DataJobRepository dataJobRepository;
    private final DataJobStatusFollowManager dataJobStatusFollowManager;
    private final DataJobHandleManager dataJobHandleManager;
    private final DataJobProperties dataJobProperties;

    /**
     * 兆底：扫描长时间处于 WAIT 状态的 reqJob，补发 watch_dispatch 延迟消息。
     * 每 5 分钟执行一次，由 ScheduledTaskLockAspect 保证分布式锁。
     */
    @Scheduled(cron = "0 0/5 * * * ?")
    public void recoverStuckDispatchJob() {
        // 检查 watch_dispatch 配置是否启用
        DataJobProperties.RetryDelayMqMessageConfig config =
                dataJobProperties.getRetryDelayMqMessageConfig(JobStatusFollowFactory.Watch_Dispatch);
        DataJobProperties.RetryDelayMqMessageConfig triggerConfig =
                dataJobProperties.getRetryDelayMqMessageConfig(JobStatusFollowFactory.Watch_Dispatch_Trigger);
        boolean dispatchEnabled = config != null && !config.isClose();
        boolean triggerDispatchEnabled = triggerConfig != null && !triggerConfig.isClose();
        if (!dispatchEnabled && !triggerDispatchEnabled) {
            log.info("recoverStuckDispatchJob: watch_dispatch 和 watch_dispatch_trigger 配置均未启用或已关闭，跳过");
            return;
        }
        long stuckSeconds = dataJobProperties.getReqJobRecoveryStuckSeconds();
        Date threshold = new Date(System.currentTimeMillis() - stuckSeconds * 1000);
        List<DataJobReqDO> stuckList = dataJobReqRepository.lambdaQuery()
                .eq(DataJobReqDO::getStatus, BizConstant.DataJobReq.STATUS_WAIT)
                .and(w -> w.isNull(DataJobReqDO::getLastDispatchTime)
                        .or().lt(DataJobReqDO::getLastDispatchTime, threshold))
                .list();
        if (stuckList.isEmpty()) {
            log.info("recoverStuckDispatchJob: 无卡住的分发任务");
            return;
        }

        log.info("recoverStuckDispatchJob: 扫描到 {} 个卡住的分发任务", stuckList.size());
        for (DataJobReqDO reqDO : stuckList) {
            try {
                // 根据 reqJobOrigin 判断是否应该补发
                boolean isTrigger = ReqJobOrigin.Trigger.getCode().equals(reqDO.getReqJobOrigin());
                if (isTrigger && !triggerDispatchEnabled) {
                    log.info("recoverStuckDispatchJob: trigger 类型兜底未启用，跳过 reqJobId={}", reqDO.getReqJobId());
                    continue;
                }
                if (!isTrigger && !dispatchEnabled) {
                    log.info("recoverStuckDispatchJob: tui 类型兜底未启用，跳过 reqJobId={}", reqDO.getReqJobId());
                    continue;
                }
                log.info("recoverStuckDispatchJob: 补发 watch_dispatch 消息 reqJobId={}, status={}, lastDispatchTime={}, origin={}",
                        reqDO.getReqJobId(), reqDO.getStatus(), reqDO.getLastDispatchTime(), reqDO.getReqJobOrigin());
                dataJobStatusFollowManager.sendStatusFollowMess(
                        JobStatusFollowFactory.buildFollowDispatch(reqDO));
            } catch (Exception e) {
                log.error("recoverStuckDispatchJob: 补发失败 reqJobId={}", reqDO.getReqJobId(), e);
            }
        }
    }

    /**
     * 重试未送达的作业：扫描 WAIT 状态的 job，若目标 agent 在本节点在线则通过 WS 发送。
     * <p>
     * 每个节点独立执行（@RunOnEveryNode），仅处理本节点持有的 WS 连接。
     * 通过 CAS（WHERE status=WAIT）保证多节点不会重复下发。
     * <p>
     * 仅查询最近 {@link DataJobProperties#getJobDeliveryTimeoutDays()} 天内的数据，
     * 超过该窗口仍处于 WAIT 的 job 将被标记为 FAIL，避免无限重试。
     */
    @RunOnEveryNode
    @Scheduled(cron = "0/30 * * * * ?")
    public void retryUndeliveredJobs() {
        long stuckSeconds = dataJobProperties.getJobDeliveryRetryStuckSeconds();
        Date stuckThreshold = new Date(System.currentTimeMillis() - stuckSeconds * 1000);

        long timeoutDays = dataJobProperties.getJobDeliveryTimeoutDays();
        Date timeoutThreshold = new Date(System.currentTimeMillis() - timeoutDays * 24 * 3600 * 1000);

        List<DataJobDO> waitJobs = dataJobRepository.lambdaQuery()
                .eq(DataJobDO::getStatus, BizConstant.DataJob.STATUS_WAIT)
                .eq(DataJobDO::getLocationType, BizConstant.DataJob.Location_Type_EDGE)
                .lt(DataJobDO::getCreateTime, stuckThreshold)
                .gt(DataJobDO::getCreateTime, timeoutThreshold)
                .list();

        // 超时兜底：将超过 timeoutDays 仍处于 WAIT 的 job 标记为 FAIL，防止无限重试
        List<DataJobDO> expiredJobs = dataJobRepository.lambdaQuery()
                .select(DataJobDO::getId)
                .eq(DataJobDO::getStatus, BizConstant.DataJob.STATUS_WAIT)
                .eq(DataJobDO::getLocationType, BizConstant.DataJob.Location_Type_EDGE)
                .le(DataJobDO::getCreateTime, timeoutThreshold)
                .list();
        if (!expiredJobs.isEmpty()) {
            dataJobRepository.lambdaUpdate()
                    .set(DataJobDO::getStatus, BizConstant.DataJob.STATUS_FAIL)
                    .set(DataJobDO::getSceneDataStatus, BizConstant.DataJob.Scene_status_FAIL)
                    .set(DataJobDO::getCauseCode, StatusCause.DELIVERY_TIMEOUT.getCode())
                    .set(DataJobDO::getCauseMsg, StatusCause.DELIVERY_TIMEOUT.getDesc())
                    .set(DataJobDO::getJobEndTime, new Date())
                    .eq(DataJobDO::getStatus, BizConstant.DataJob.STATUS_WAIT)
                    .eq(DataJobDO::getLocationType, BizConstant.DataJob.Location_Type_EDGE)
                    .le(DataJobDO::getCreateTime, timeoutThreshold)
                    .update();
            log.warn("retryUndeliveredJobs: {} 个 job 超过 {} 天未送达，已标记 FAIL", expiredJobs.size(), timeoutDays);
        }

        if (waitJobs.isEmpty()) {
            return;
        }

        int delivered = 0;
        for (DataJobDO job : waitJobs) {
            try {
                if (dataJobHandleManager.retrySendJob(job)) {
                    delivered++;
                }
            } catch (Exception e) {
                log.error("retryUndeliveredJobs: jobId={} 重试失败", job.getId(), e);
            }
        }

        if (delivered > 0) {
            log.info("retryUndeliveredJobs: 扫描 {} 个 WAIT job, 本节点成功下发 {} 个", waitJobs.size(), delivered);
        }
    }
}

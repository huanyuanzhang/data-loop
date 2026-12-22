package com.deepway.adc.data.management.job;

import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetSyncClipDO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetSyncTaskDO;
import com.deepway.adc.data.management.dal.mysql.dataset.DatasetSyncClipMapper;
import com.deepway.adc.data.management.dal.mysql.dataset.DatasetSyncTaskMapper;
import com.deepway.adc.data.management.dal.redis.RedisKeyConstants;
import com.deepway.adc.data.management.enums.dataset.DatasetSyncTaskStatusEnum;
import com.deepway.adc.data.management.framework.biz.config.DataBizProperties;
import com.deepway.adc.data.management.service.dataset.sync.DatasetSyncService;
import com.deepway.adc.framework.tenant.core.aop.TenantIgnore;
import com.deepway.adc.framework.tenant.core.util.TenantUtils;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Objects;
import java.util.concurrent.TimeUnit;

/**
 * 数据集跨云同步兜底定时任务。
 * <p>
 * 批量终态消息可能丢批（Worker 发送失败重试耗尽）、实例可能中途失败（节点一失败 / Worker 被 Ray 杀死），
 * 此时剩余 Clip 的终态消息永远不会到达，任务会卡在 SCANNING/COPYING。
 * 本任务周期扫描「同步中且 update_time 超时」的任务（批量终态到达会刷新 update_time，长时间无消息判定实例已死）：
 * PENDING 行全部置 FAILED（error_message = 「流水线结束未收到终态上报」）一刀切暴露给人排查，随后按五计数推进：
 * 任一失败 → 任务 FAILED；全部成功/跳过 → 收敛（写 _SYNC_SUCCESS + 副本 AVAILABLE）。
 * 分布式单实例由 ScheduledTaskLockAspect 保证；@TenantIgnore 跨租户扫描，租户按 task.tenantId 显式注入。
 */
@Slf4j
@Component
@EnableScheduling
@RequiredArgsConstructor
public class DatasetSyncRecoveryJob {

    private final DataBizProperties dataBizProperties;
    private final DatasetSyncTaskMapper taskMapper;
    private final DatasetSyncClipMapper clipMapper;
    private final DatasetSyncService datasetSyncService;
    private final RedissonClient redissonClient;

    @TenantIgnore
    @Scheduled(fixedDelay = 600_000L, initialDelay = 300_000L)
    public void recoverStaleSyncTasks() {
        if (!Boolean.TRUE.equals(dataBizProperties.getDatasetSyncRecoveryEnabled())) {
            return;
        }
        Integer batchSize = dataBizProperties.getDatasetSyncRecoveryBatchSize();
        LocalDateTime olderThan = LocalDateTime.now()
                .minusMinutes(dataBizProperties.getDatasetSyncRecoveryStaleMinutes() == null
                        ? 720 : dataBizProperties.getDatasetSyncRecoveryStaleMinutes());
        List<DatasetSyncTaskDO> staleTasks = taskMapper.selectSyncingStaleTasks(olderThan,
                batchSize == null ? 50 : batchSize);
        if (staleTasks.isEmpty()) {
            return;
        }
        log.info("[recoverStaleSyncTasks][扫描到 {} 个同步中超时任务,开始兜底处理]", staleTasks.size());
        int handled = 0;
        for (DatasetSyncTaskDO task : staleTasks) {
            try {
                if (Boolean.TRUE.equals(TenantUtils.execute(task.getTenantId(), () -> recoverOne(task)))) {
                    handled++;
                }
            } catch (Exception e) {
                log.error("[recoverStaleSyncTasks][单项兜底失败跳过, taskId:{}]", task.getId(), e);
            }
        }
        log.info("[recoverStaleSyncTasks][本轮完成, scanned:{}, handled:{}]", staleTasks.size(), handled);
    }

    private boolean recoverOne(DatasetSyncTaskDO task) {
        RLock lock = redissonClient.getLock(RedisKeyConstants.LOCK_DATASET_SYNC_TASK_PREFIX
                + task.getTenantId() + ":" + task.getVersionId() + ":" + task.getTargetRegion());
        boolean locked;
        try {
            locked = lock.tryLock(10, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        }
        if (!locked) {
            return false;
        }
        try {
            // 锁内复查：仍同步中且 attempt 未变才兜底（防与 retry/在途终态消费并发）
            DatasetSyncTaskDO current = taskMapper.selectById(task.getId());
            if (current == null || !DatasetSyncTaskStatusEnum.valueOf(current.getStatus()).isActive()
                    || !Objects.equals(current.getAttempt(), task.getAttempt())) {
                return false;
            }
            DatasetSyncClipMapper.CountRow counts = clipMapper.aggregateCounts(current.getId());
            long pending = counts.getPending() == null ? 0 : counts.getPending();
            if (pending > 0) {
                clipMapper.failAllPendingGuarded(current.getId(), current.getAttempt(), "流水线结束未收到终态上报");
                log.warn("[recoverOne][兜底:流水线结束未收到终态上报,PENDING行全部置FAILED, taskId:{}, pending:{}]",
                        current.getId(), pending);
                counts = clipMapper.aggregateCounts(current.getId());
            }
            long failed = counts.getFailed() == null ? 0 : counts.getFailed();
            if (failed > 0) {
                taskMapper.updateStatusGuarded(current.getId(), current.getStatus(),
                        DatasetSyncTaskStatusEnum.FAILED.getStatus(), failed + " 个 Clip 同步失败");
                log.info("[recoverOne][兜底后任务失败, taskId:{}, failed:{}]", current.getId(), failed);
                return true;
            }
            // 明细行未落库完整（异步补插中断）：不收敛，直接置 FAILED 暴露人工排查，重试会按 ON CONFLICT 补插缺失行
            long total = counts.getTotal() == null ? 0 : counts.getTotal();
            long expect = current.getTotalClipCount() == null ? 0 : current.getTotalClipCount();
            if (total < expect) {
                taskMapper.failIfActive(current.getId(),
                        "明细落库不完整(" + total + "/" + expect + ")");
                log.warn("[recoverOne][明细落库不完整,任务置失败, taskId:{}, total:{}, expect:{}]",
                        current.getId(), total, expect);
                return true;
            }
        } finally {
            lock.unlock();
        }
        // 收敛含对象存储写（_SYNC_SUCCESS），放锁外避免拉长锁窗口
        datasetSyncService.convergeTaskIfComplete(task.getId());
        return true;
    }
}

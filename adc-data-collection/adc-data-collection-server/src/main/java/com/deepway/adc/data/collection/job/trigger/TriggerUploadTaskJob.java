package com.deepway.adc.data.collection.job.trigger;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerEventDO;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerUploadFileDO;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerUploadTaskDO;
import com.deepway.adc.data.collection.dal.postgresql.trigger.TriggerDataMapper;
import com.deepway.adc.data.collection.dal.postgresql.trigger.TriggerEventMapper;
import com.deepway.adc.data.collection.dal.postgresql.trigger.TriggerUploadFileMapper;
import com.deepway.adc.data.collection.dal.postgresql.trigger.TriggerUploadTaskMapper;
import com.deepway.adc.data.collection.enums.trigger.TriggerEventStatus;
import com.deepway.adc.data.collection.enums.trigger.TriggerFileStatus;
import com.deepway.adc.data.collection.enums.trigger.TriggerTaskStatus;
import com.deepway.adc.data.collection.service.trigger.TriggerEventService;
import com.deepway.adc.data.collection.service.trigger.TriggerUploadService;
import com.deepway.adc.data.collection.service.trigger.UploadRuleEnginePolicyService;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.util.CollectionUtils;

import java.time.LocalDateTime;
import java.util.List;

/**
 * Trigger 上传任务定时任务。
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class TriggerUploadTaskJob {

    private static final int REPAIR_BATCH_SIZE = 500;

    private static final int BOS_COMPENSATE_TASK_BATCH_SIZE = 50;

    private final TriggerUploadService triggerUploadService;
    private final TriggerEventService triggerEventService;
    private final TriggerEventMapper triggerEventMapper;
    private final TriggerUploadTaskMapper triggerUploadTaskMapper;
    private final TriggerUploadFileMapper triggerUploadFileMapper;
    private final TriggerDataMapper triggerDataMapper;
    private final UploadRuleEnginePolicyService uploadRuleEnginePolicyService;

    /**
     * 补偿文件上传回执丢失：仅处理仍无上传结果的 PENDING 文件，
     * 车端已将对象写入 BOS 时以 BOS 对象摘要为准补齐文件状态与 oss 字段。
     */
    @Scheduled(initialDelay = 45000, fixedDelay = 60000)
    public void compensateUploadedFilesFromBosScheduled() {
        LocalDateTime repairAfter = LocalDateTime.now().minusDays(2);
        LocalDateTime repairBefore = LocalDateTime.now().minusMinutes(10);
        List<TriggerUploadTaskDO> tasks = triggerUploadTaskMapper.selectList(
                Wrappers.<TriggerUploadTaskDO>lambdaQuery()
                        .in(TriggerUploadTaskDO::getTaskStatus,
                                TriggerTaskStatus.PENDING,
                                TriggerTaskStatus.AUTHORIZED,
                                TriggerTaskStatus.UPLOADING,
                                TriggerTaskStatus.FAILED,
                                TriggerTaskStatus.EXPIRED)
                        .ge(TriggerUploadTaskDO::getCreateTime, repairAfter)
                        .lt(TriggerUploadTaskDO::getCreateTime, repairBefore)
                        .eq(TriggerUploadTaskDO::getDeleted, false)
                        .orderByAsc(TriggerUploadTaskDO::getCreateTime)
                        .orderByAsc(TriggerUploadTaskDO::getId)
                        .last("limit " + BOS_COMPENSATE_TASK_BATCH_SIZE)
        );
        if (CollectionUtils.isEmpty(tasks)) {
            return;
        }
        int taskCount = 0;
        int fileCount = 0;
        for (TriggerUploadTaskDO task : tasks) {
            try {
                int compensated = triggerUploadService.compensateUploadedFilesFromBos(task.getTaskId());
                if (compensated > 0) {
                    taskCount++;
                    fileCount += compensated;
                }
            } catch (Exception e) {
                log.warn("compensateUploadedFilesFromBosScheduled,反查 BOS 补偿上传文件失败,eventId={},taskId={},Exception={}",
                        task.getEventId(), task.getTaskId(), e.getMessage(), e);
            }
        }
        if (fileCount > 0) {
            log.info("compensateUploadedFilesFromBosScheduled,反查 BOS 补偿上传文件完成,tasks={},files={}", taskCount, fileCount);
        }
    }

    /**
     * 兜底修正上传任务状态：以文件表最新状态为准，失败/超时任务也允许被修正。
     */
    @Scheduled(initialDelay = 30000, fixedDelay = 30000)
    public void repairUploadTaskStatusesScheduled() {
        LocalDateTime repairAfter = LocalDateTime.now().minusDays(2);
        List<TriggerUploadTaskDO> tasks = triggerUploadTaskMapper.selectList(
                Wrappers.<TriggerUploadTaskDO>lambdaQuery()
                        .in(TriggerUploadTaskDO::getTaskStatus,
                                TriggerTaskStatus.PENDING,
                                TriggerTaskStatus.AUTHORIZED,
                                TriggerTaskStatus.UPLOADING,
                                TriggerTaskStatus.FAILED,
                                TriggerTaskStatus.EXPIRED)
                        .ge(TriggerUploadTaskDO::getCreateTime, repairAfter)
                        .ne(TriggerUploadTaskDO::getDeleted, true)
                        .orderByAsc(TriggerUploadTaskDO::getId)
                        .last("limit " + REPAIR_BATCH_SIZE)
        );
        if (CollectionUtils.isEmpty(tasks)) {
            return;
        }
        for (TriggerUploadTaskDO task : tasks) {
            try {
                triggerUploadService.aggregateUploadTaskStatus(task.getTaskId());
            } catch (Exception e) {
                log.warn("repairUploadTaskStatusesScheduled,修正上传任务状态失败,eventId={},taskId={},Exception={}", task.getEventId(), task.getTaskId(), e.getMessage(), e);
            }
        }
    }

    /**
     * 补偿事件状态：只扫描非完成事件，通过关联 task 的最新聚合结果修正 event。
     */
    @Scheduled(initialDelay = 30000, fixedDelay = 30000)
    public void repairUploadEventStatusesScheduled() {
        LocalDateTime repairAfter = LocalDateTime.now().minusDays(2);
        List<TriggerEventDO> events = triggerEventMapper.selectList(
                Wrappers.<TriggerEventDO>lambdaQuery()
                        .in(TriggerEventDO::getEventStatus,
                                TriggerEventStatus.ACCEPTED,
                                TriggerEventStatus.UPLOADING,
                                TriggerEventStatus.FAILED,
                                TriggerEventStatus.TIMEOUT)
                        .eq(TriggerEventDO::getUploadTaskCreated, true)
                        .ge(TriggerEventDO::getCreateTime, repairAfter)
                        .ne(TriggerEventDO::getDeleted, true)
                        .orderByAsc(TriggerEventDO::getId)
                        .last("limit " + REPAIR_BATCH_SIZE)
        );
        if (CollectionUtils.isEmpty(events)) {
            return;
        }
        int count = 0;
        for (TriggerEventDO event : events) {
            TriggerUploadTaskDO task = triggerUploadTaskMapper.selectOne(Wrappers.<TriggerUploadTaskDO>lambdaQuery()
                    .eq(TriggerUploadTaskDO::getEventId, event.getEventId())
                    .ne(TriggerUploadTaskDO::getDeleted, true)
                    .orderByDesc(TriggerUploadTaskDO::getId)
                    .last("limit 1"));
            if (task == null || eventStatusMatchedTask(event, task)) {
                continue;
            }
            // 任务已合并而事件还停在 COMPLETED：repair 不再处理 MERGED 任务，这里直接联动事件
            if (TriggerTaskStatus.MERGED.equals(task.getTaskStatus())) {
                try {
                    triggerUploadService.markEventMerged(event.getEventId());
                    // 合并完成后分配 PingCode 责任人（幂等，失败由补偿任务重试）
                    triggerEventService.assignPingCodeAssignee(event.getEventId());
                    count++;
                } catch (Exception e) {
                    log.warn("repairUploadEventStatusesScheduled,事件合并状态联动失败,eventId={},taskId={},Exception={}",
                            event.getEventId(), task.getTaskId(), e.getMessage(), e);
                }
                continue;
            }
            try {
                triggerUploadService.aggregateUploadTaskStatus(task.getTaskId());
                count++;
            } catch (Exception e) {
                log.warn("repairUploadEventStatusesScheduled,补偿事件状态失败,eventId={},taskId={},Exception={}",
                        event.getEventId(), task.getTaskId(), e.getMessage(), e);
            }
        }
        if (count > 0) {
            log.info("repairUploadEventStatusesScheduled,补偿事件状态完成,count={}", count);
        }
    }

    /**
     * 补偿数据入湖：扫描已完成但仍存在未入湖文件的任务，重新触发入湖检查。
     * 入湖为 task 级原子操作，存在缺 oss_key 的文件时整体暂缓，需等单文件回执补齐后由本任务重发。
     */
    @Scheduled(initialDelay = 90000, fixedDelay = 60000)
    public void compensateDataLakeSendScheduled() {
        List<String> unsentTaskIds = triggerUploadFileMapper.selectObjs(
                        Wrappers.<TriggerUploadFileDO>lambdaQuery()
                                .select(TriggerUploadFileDO::getTaskId)
                                .eq(TriggerUploadFileDO::getUploadStatus, TriggerFileStatus.COMPLETED)
                                .and(w -> w.isNull(TriggerUploadFileDO::getDataLakeSent)
                                        .or().eq(TriggerUploadFileDO::getDataLakeSent, false))
                                .groupBy(TriggerUploadFileDO::getTaskId)
                                .last("limit " + REPAIR_BATCH_SIZE))
                .stream()
                .map(Object::toString)
                .toList();
        if (CollectionUtils.isEmpty(unsentTaskIds)) {
            return;
        }
        // 只补偿已完成任务：非终态任务已由 repairUploadTaskStatusesScheduled 覆盖
        LocalDateTime repairAfter = LocalDateTime.now().minusDays(2);
        List<TriggerUploadTaskDO> tasks = triggerUploadTaskMapper.selectList(
                Wrappers.<TriggerUploadTaskDO>lambdaQuery()
                        .in(TriggerUploadTaskDO::getTaskId, unsentTaskIds)
                        .eq(TriggerUploadTaskDO::getTaskStatus, TriggerTaskStatus.COMPLETED)
                        .ge(TriggerUploadTaskDO::getCreateTime, repairAfter)
                        .ne(TriggerUploadTaskDO::getDeleted, true)
        );
        if (CollectionUtils.isEmpty(tasks)) {
            return;
        }
        int count = 0;
        for (TriggerUploadTaskDO task : tasks) {
            try {
                triggerUploadService.aggregateUploadTaskStatus(task.getTaskId());
                count++;
            } catch (Exception e) {
                log.warn("compensateDataLakeSendScheduled,补偿数据入湖失败,eventId={},taskId={},Exception={}",
                        task.getEventId(), task.getTaskId(), e.getMessage(), e);
            }
        }
        if (count > 0) {
            log.info("compensateDataLakeSendScheduled,补偿数据入湖完成,count={}", count);
        }
    }

    private boolean eventStatusMatchedTask(TriggerEventDO event, TriggerUploadTaskDO task) {
        if (TriggerTaskStatus.EXPIRED.equals(task.getTaskStatus())) {
            // EXPIRED 任务无失败文件时事件为 TIMEOUT，有失败文件时为 FAILED，两者都视为匹配，避免反复修正
            return TriggerEventStatus.TIMEOUT.equals(event.getEventStatus()) || TriggerEventStatus.FAILED.equals(event.getEventStatus());
        }
        // 全 SKIPPED（跳过上传）：任务保持 PENDING，事件应为 REJECTED_UPLOAD
        if (TriggerTaskStatus.PENDING.equals(task.getTaskStatus())
                && task.getTotalFiles() != null && task.getTotalFiles() > 0
                && (task.getCompletedFiles() == null || task.getCompletedFiles() == 0)
                && (task.getFailedFiles() == null || task.getFailedFiles() == 0)) {
            return TriggerEventStatus.REJECTED_UPLOAD.equals(event.getEventStatus());
        }
        TriggerEventStatus expectedStatus = switch (task.getTaskStatus()) {
            case MERGED -> TriggerEventStatus.MERGED;
            case COMPLETED -> TriggerEventStatus.COMPLETED;
            case FAILED -> TriggerEventStatus.FAILED;
            case EXPIRED -> TriggerEventStatus.TIMEOUT;
            case PENDING, AUTHORIZED, UPLOADING -> TriggerEventStatus.UPLOADING;
        };
        return expectedStatus.equals(event.getEventStatus());
    }

    /**
     * 轮询数据合并结果：扫描已完成但尚未合并的任务，
     * dm_trigger_data（adc-data-management 维护，同库）中已有该事件记录即置为合并完成。
     */
    @Scheduled(initialDelay = 120000, fixedDelay = 60000)
    public void markDataMergedScheduled() {
        // 合并由下游模块异步处理，周期可能长于上传，扫描窗口放宽到 30 天
        LocalDateTime mergeAfter = LocalDateTime.now().minusDays(7);
        List<TriggerUploadTaskDO> tasks = triggerUploadTaskMapper.selectList(
                Wrappers.<TriggerUploadTaskDO>lambdaQuery()
                        .eq(TriggerUploadTaskDO::getTaskStatus, TriggerTaskStatus.COMPLETED)
                        .ge(TriggerUploadTaskDO::getCreateTime, mergeAfter)
                        .ne(TriggerUploadTaskDO::getDeleted, true)
                        .orderByAsc(TriggerUploadTaskDO::getId)
                        .last("limit " + REPAIR_BATCH_SIZE));
        if (CollectionUtils.isEmpty(tasks)) {
            return;
        }
        int count = 0;
        for (TriggerUploadTaskDO task : tasks) {
            try {
                if (triggerDataMapper.countByEventId(task.getEventId()) <= 0) {
                    continue;
                }
                TriggerUploadTaskDO update = new TriggerUploadTaskDO();
                update.setTaskStatus(TriggerTaskStatus.MERGED);
                update.setUpdater("system");
                int updated = triggerUploadTaskMapper.update(update, Wrappers.<TriggerUploadTaskDO>lambdaUpdate()
                        .eq(TriggerUploadTaskDO::getId, task.getId())
                        .eq(TriggerUploadTaskDO::getTaskStatus, TriggerTaskStatus.COMPLETED));
                if (updated <= 0) {
                    log.info("markDataMergedScheduled,任务状态已被变更,跳过合并标记,eventId={},taskId={}", task.getEventId(), task.getTaskId());
                    continue;
                }
                task.setTaskStatus(TriggerTaskStatus.MERGED);
                // 联动事件：最新任务合并完成即事件合并完成，合并历史由 markEventMerged 统一记录；repair 已不再回写 MERGED 任务的事件状态
                triggerUploadService.markEventMerged(task.getEventId());
                // 合并完成后分配 PingCode 责任人（幂等，失败由补偿任务重试）
                triggerEventService.assignPingCodeAssignee(task.getEventId());
                count++;
                log.info("markDataMergedScheduled,任务数据合并完成,eventId={},taskId={}", task.getEventId(), task.getTaskId());
            } catch (Exception e) {
                log.warn("markDataMergedScheduled,检查数据合并状态失败,eventId={},taskId={},Exception={}", task.getEventId(), task.getTaskId(), e.getMessage(), e);
            }
        }
        if (count > 0) {
            log.info("markDataMergedScheduled,数据合并状态更新完成,count={}", count);
        }
    }

    /**
     * 检查并标记过期的上传任务。
     * 根据 sts_meta_json.expiration 判断 STS 凭证是否过期，过期则更新状态为 EXPIRED。
     */
    @Scheduled(initialDelay = 60000, fixedDelay = 60000)
    public void markExpiredTasksScheduled() {
        int count = triggerUploadService.markExpiredTasks();
        if (count > 0) {
            log.info("markExpiredTasksScheduled,标记过期上传任务完成,count={}", count);
        }
    }

    /**
     * 配额用量对账：每小时从 trigger_upload_file 重新聚合实际用量，修正因并发或异常导致的配额计数漂移。
     */
    @Scheduled(initialDelay = 300000, fixedDelay = 3600000)
    public void reconcileQuotaUsageScheduled() {
        int count = uploadRuleEnginePolicyService.reconcileQuotaUsage();
        if (count > 0) {
            log.info("reconcileQuotaUsageScheduled,配额对账完成,count={}", count);
        }
    }
}

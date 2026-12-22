package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.dal.dataobject.TaggerBackfillSegmentDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerTaggingTaskDO;
import com.deepway.adc.datamini.repository.TaggerBackfillSegmentRepository;
import com.deepway.adc.datamini.enums.TaggerSegmentStatusEnum;
import com.deepway.adc.datamini.enums.TaggerTaskEndReasonEnum;
import com.deepway.adc.datamini.enums.TaggerTaskStatusEnum;
import com.deepway.adc.datamini.repository.TaggerClipTagGapRepository;
import com.deepway.adc.datamini.repository.TaggerPipelineRunRefRepository;
import com.deepway.adc.datamini.repository.TaggerTaggingTaskRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 作业行终态收敛的独立事务服务（从 {@link TaggerBackfillTaskService} 抽出，D-04 / D-05 §11.1 / D-06）。
 * <p>
 * 抽出原因：终态判定 {@link #tryComplete} 与版本落后批量终结 {@link #terminateVersionSuperseded} 各含多条
 * 写语句（状态 CAS + 执行权释放 / gap 批量终结 + 分段收尾），必须整体原子。原实现同类自调用会绕过 Spring AOP
 * 代理导致 {@code @Transactional} 失效——从非事务方法（scanAndDispatchOnce/advanceCursor）触发时这些多步操作
 * 不在同一事务，崩溃可致状态不一致。独立成 Bean 后经代理调用，事务边界稳定生效。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class TaggerJobLifecycleService {

    private final TaggerTaggingTaskRepository taggingTaskRepository;
    private final TaggerClipTagGapRepository clipTagGapRepository;
    private final TaggerBackfillSegmentRepository backfillSegmentRepository;
    private final TaggerPipelineRunRefRepository pipelineRunRefRepository;

    /**
     * 自动终态判定（D-04 终态口径）：全部分段 DONE 且无在途 run 时进入终态——
     * 名下无遗留未达成 gap → COMPLETED；存在失败/未达成项 → COMPLETED_WITH_ERRORS。
     * 终态后释放名下非在途未达成项执行权（§11.1，task_id → NULL 保留 last_task_id）。
     * 支持 RUNNING / PAUSED 两种来源状态（PAUSED 只阻断新发起，不阻断结算，D-05）。
     */
    @Transactional(rollbackFor = Exception.class)
    public void tryComplete(TaggerTaggingTaskDO task) {
        Long taskId = task.getId();
        if (backfillSegmentRepository.countUnfinished(taskId) > 0) {
            return;
        }
        if (pipelineRunRefRepository.countInflightByTask(taskId) > 0) {
            return;
        }
        // 释放前先据名下遗留 gap 判定终态：认领成功即达成的项已被删除/回调消解，遗留项均为失败/未达成
        boolean hasFailure = !clipTagGapRepository.selectByTaskId(taskId).isEmpty();
        String fromStatus = task.getStatus();
        String toStatus = hasFailure ? TaggerTaskStatusEnum.COMPLETED_WITH_ERRORS.name()
                : TaggerTaskStatusEnum.COMPLETED.name();
        int updated;
        if (hasFailure) {
            updated = taggingTaskRepository.finishWithReason(taskId, fromStatus, toStatus, null);
        } else {
            updated = taggingTaskRepository.finish(taskId, fromStatus, toStatus);
        }
        if (updated == 0) {
            // 并发已被推进（人工暂停/结束或另一巡检），放弃本次判定
            return;
        }
        clipTagGapRepository.releaseNonInflightByTask(taskId);
        log.info("[TaggerJobLifecycleService] 作业行自然终结, taskId={}, from={}, to={}", taskId, fromStatus, toStatus);
    }

    /**
     * 版本落后任务级批量终结（D-06 规则 4）：一次性将名下非在途未发起项置 FAILED 并释放执行权、
     * 停止扫描（分段全部标 DONE），记录 end_reason = VERSION_SUPERSEDED，收尾为 COMPLETED_WITH_ERRORS。
     * 在途 run 由回调照常结算（不写 history 的版本失败不影响在途项，D-06 规则 2）。
     * status 表不做版本终结留痕：未发起项不伪造尝试态，在途项尝试态由回调正常收敛，
     * 终结事实由 end_reason 与 gap 终结记录承载。
     */
    @Transactional(rollbackFor = Exception.class)
    public void terminateVersionSuperseded(TaggerTaggingTaskDO task) {
        Long taskId = task.getId();
        clipTagGapRepository.batchMarkFailedNonInflightByTask(taskId);
        markAllSegmentsDone(taskId);
        String fromStatus = task.getStatus();
        int updated = taggingTaskRepository.finishWithReason(taskId, fromStatus,
                TaggerTaskStatusEnum.COMPLETED_WITH_ERRORS.name(), TaggerTaskEndReasonEnum.VERSION_SUPERSEDED.name());
        if (updated == 0) {
            log.warn("[TaggerJobLifecycleService] 版本落后终结 CAS 失败（并发已推进）, taskId={}, from={}", taskId, fromStatus);
            return;
        }
        log.warn("[TaggerJobLifecycleService] 作业行版本落后批量终结, taskId={}, target={}", taskId, task.getTargetVersion());
    }

    private void markAllSegmentsDone(Long taskId) {
        for (TaggerBackfillSegmentDO segment : backfillSegmentRepository.selectByTaskId(taskId)) {
            if (!TaggerSegmentStatusEnum.DONE.name().equals(segment.getStatus())) {
                backfillSegmentRepository.updateCursor(segment.getId(), segment.getSeqTo());
                backfillSegmentRepository.updateStatus(segment.getId(), TaggerSegmentStatusEnum.DONE.name());
            }
        }
    }
}

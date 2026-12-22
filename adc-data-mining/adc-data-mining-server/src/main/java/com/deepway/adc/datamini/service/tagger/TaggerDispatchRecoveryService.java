package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagGapDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerDispatchBatchDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerTaggingTaskDO;
import com.deepway.adc.datamini.enums.TaggerDispatchBatchStatusEnum;
import com.deepway.adc.datamini.enums.TaggerDispatchStateEnum;
import com.deepway.adc.datamini.enums.TaggerTaskStatusEnum;
import com.deepway.adc.datamini.enums.TaggerTaskTypeEnum;
import com.deepway.adc.datamini.repository.TaggerClipTagGapRepository;
import com.deepway.adc.datamini.repository.TaggerDispatchBatchRepository;
import com.deepway.adc.datamini.repository.TaggerTaggingTaskRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 对关窗后未登记 run_ref 的滞留批次进行可查收尾。 */
@Slf4j
@Service
@RequiredArgsConstructor
public class TaggerDispatchRecoveryService {

    private final TaggerDispatchBatchRepository dispatchBatchRepository;
    private final TaggerClipTagGapRepository clipTagGapRepository;
    private final TaggerTaggingTaskRepository taggingTaskRepository;

    /**
     * 收尾滞留批次：批次置 FAILED、名下已认领缺口归失败。REALTIME 攒批实例一实例一批次，
     * 收尾即任务终态；补扫作业行分段未必扫描完，不在此终结任务——补扫调度器仍会继续推进扫描，
     * 终态由巡检在全部分段 DONE 后统一判定（遗留失败缺口会使收尾为带错终态）。
     */
    @Transactional(rollbackFor = Exception.class)
    public void recover(TaggerDispatchBatchDO batch) {
        if (batch.getSourceTaskId() == null || dispatchBatchRepository.claimRecovery(batch.getId()) == 0) {
            return;
        }
        dispatchBatchRepository.markDispatchState(batch.getId(), TaggerDispatchStateEnum.FAILED.name(), "发起等待超时，未登记平台 run");
        dispatchBatchRepository.updateStatus(batch.getId(), TaggerDispatchBatchStatusEnum.BUILDING.name(),
                TaggerDispatchBatchStatusEnum.FAILED.name());
        for (TaggerClipTagGapDO gap : clipTagGapRepository.selectByTaskId(batch.getSourceTaskId())) {
            clipTagGapRepository.markFailedById(gap.getId());
        }
        TaggerTaggingTaskDO task = taggingTaskRepository.selectById(batch.getSourceTaskId());
        if (task == null || !TaggerTaskTypeEnum.REALTIME.name().equals(task.getTaskType())) {
            log.error("[TaggerDispatchRecoveryService] 发起异常批次已收尾，作业行任务不在此终结, batchId={}, taskId={}",
                    batch.getId(), batch.getSourceTaskId());
            return;
        }
        taggingTaskRepository.finish(batch.getSourceTaskId(), TaggerTaskStatusEnum.RUNNING.name(),
                TaggerTaskStatusEnum.COMPLETED_WITH_ERRORS.name());
        log.error("[TaggerDispatchRecoveryService] 无 run_ref 发起异常已收尾, batchId={}, taskId={}",
                batch.getId(), batch.getSourceTaskId());
    }
}

package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagHistoryDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagStatusDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerDispatchBatchDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerPipelineRunRefDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerTaggingTaskDO;
import com.deepway.adc.datamini.repository.TaggerRepository;
import com.deepway.adc.datamini.enums.TaggerDispatchBatchStatusEnum;
import com.deepway.adc.datamini.enums.TaggerSettleStatusEnum;
import com.deepway.adc.datamini.enums.TaggerTaskStatusEnum;
import com.deepway.adc.datamini.enums.TaggerTaskTypeEnum;
import com.deepway.adc.datamini.repository.TaggerClipTagGapRepository;
import com.deepway.adc.datamini.repository.TaggerClipTagHistoryRepository;
import com.deepway.adc.datamini.repository.TaggerClipTagStatusRepository;
import com.deepway.adc.datamini.repository.TaggerDispatchBatchRepository;
import com.deepway.adc.datamini.repository.TaggerPipelineRunRefRepository;
import com.deepway.adc.datamini.repository.TaggerTaggingTaskRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 收尾清点行型分支测试：补扫作业行（BACKFILL/RETAG/RETRY）终态统一收口到
 * {@link TaggerJobLifecycleService#tryComplete}（须全部分段 DONE 才可收尾），
 * 回调结算路径不得绕过分段防线把扫描中的作业行提前置终态；REALTIME 实例保持就地清点收尾。
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class PipelineCallbackServiceTaskFinishTest {

    private static final Long RUN_ID = 1L;
    private static final Long BATCH_ID = 5L;
    private static final Long TASK_ID = 9L;

    @Mock private TaggerPipelineRunRefRepository pipelineRunRefRepository;
    @Mock private TaggerRepository taggerRepository;
    @Mock private TaggerClipTagHistoryRepository clipTagHistoryRepository;
    @Mock private TaggerClipTagStatusRepository clipTagStatusRepository;
    @Mock private TaggerClipTagGapRepository clipTagGapRepository;
    @Mock private TaggerDispatchBatchRepository dispatchBatchRepository;
    @Mock private TaggerTaggingTaskRepository taggingTaskRepository;
    @Mock private TaggerJobLifecycleService jobLifecycleService;

    @InjectMocks private PipelineCallbackService service;

    @Test
    void run收齐结算_补扫作业行_收口到生命周期服务判定() {
        stubSettledBatch();
        when(taggingTaskRepository.selectById(TASK_ID)).thenReturn(task(TaggerTaskTypeEnum.BACKFILL.name()));

        service.settleRunByPatrol(runRef());

        verify(jobLifecycleService).tryComplete(any(TaggerTaggingTaskDO.class));
        verify(taggingTaskRepository, never()).finish(anyLong(), anyString(), anyString());
    }

    @Test
    void run收齐结算_REALTIME实例_就地按剩余缺口收尾() {
        stubSettledBatch();
        when(taggingTaskRepository.selectById(TASK_ID)).thenReturn(task(TaggerTaskTypeEnum.REALTIME.name()));
        when(clipTagGapRepository.selectByTaskId(TASK_ID)).thenReturn(List.of());

        service.settleRunByPatrol(runRef());

        verify(jobLifecycleService, never()).tryComplete(any());
        verify(taggingTaskRepository).finish(TASK_ID,
                TaggerTaskStatusEnum.RUNNING.name(), TaggerTaskStatusEnum.COMPLETED.name());
    }

    @Test
    void run收齐结算_存在在途run_不收尾() {
        stubSettledBatch();
        when(pipelineRunRefRepository.countInflightByTask(TASK_ID)).thenReturn(1L);
        when(taggingTaskRepository.selectById(TASK_ID)).thenReturn(task(TaggerTaskTypeEnum.BACKFILL.name()));

        service.settleRunByPatrol(runRef());

        verify(jobLifecycleService, never()).tryComplete(any());
        verify(taggingTaskRepository, never()).finish(anyLong(), anyString(), anyString());
    }

    @Test
    void run超时兜底结算_缺口行释放并统一置FAILED() {
        when(pipelineRunRefRepository.updateRunStatus(eq(RUN_ID), eq("TIMEOUT"), any())).thenReturn(1);
        TaggerClipTagStatusDO inFlight = new TaggerClipTagStatusDO();
        inFlight.setClipNo("clip-1");
        inFlight.setTaggerId(1L);
        when(clipTagStatusRepository.selectByRunIdAndDispatched(runRef().getPipelineRunId()))
                .thenReturn(List.of(inFlight));
        stubSettledBatch();
        when(taggingTaskRepository.selectById(TASK_ID)).thenReturn(task(TaggerTaskTypeEnum.REALTIME.name()));
        when(clipTagGapRepository.selectByTaskId(TASK_ID)).thenReturn(List.of());

        service.settleTimeoutRun(runRef());

        // 超时结算统一失败落域：释放 + 置 FAILED 一条 UPDATE（gap_type='FAILED'、task_id NULL、last_task_id 保留）
        verify(clipTagStatusRepository).updateToFailedByRunId(runRef().getPipelineRunId(), "TIMEOUT");
        verify(clipTagGapRepository).markFailedByEntity("clip-1", 1L);
    }

    /** run 收齐 + 批次全部 run 已结算 + 批次状态推进成功的公共桩 */
    private void stubSettledBatch() {
        when(pipelineRunRefRepository.selectById(RUN_ID)).thenReturn(runRef());
        when(clipTagHistoryRepository.selectByRunId(runRef().getPipelineRunId()))
                .thenReturn(List.of(new TaggerClipTagHistoryDO()));
        when(pipelineRunRefRepository.markSettled(RUN_ID)).thenReturn(1);
        when(dispatchBatchRepository.selectByIdForUpdate(BATCH_ID))
                .thenReturn(batch(TaggerDispatchBatchStatusEnum.DISPATCHED.name()));
        when(pipelineRunRefRepository.selectByBatchId(BATCH_ID)).thenReturn(List.of(runRef()));
        when(dispatchBatchRepository.updateStatus(eq(BATCH_ID),
                eq(TaggerDispatchBatchStatusEnum.DISPATCHED.name()),
                eq(TaggerDispatchBatchStatusEnum.SETTLED.name()))).thenReturn(1);
        when(dispatchBatchRepository.selectById(BATCH_ID)).thenReturn(batch(TaggerDispatchBatchStatusEnum.SETTLED.name()));
    }

    private static TaggerPipelineRunRefDO runRef() {
        TaggerPipelineRunRefDO r = new TaggerPipelineRunRefDO();
        r.setId(RUN_ID);
        r.setPipelineRunId("run-1");
        r.setBatchId(BATCH_ID);
        r.setClipCount(1);
        r.setSettleStatus(TaggerSettleStatusEnum.SETTLED.name());
        return r;
    }

    private static TaggerDispatchBatchDO batch(String status) {
        TaggerDispatchBatchDO b = new TaggerDispatchBatchDO();
        b.setId(BATCH_ID);
        b.setSourceTaskId(TASK_ID);
        b.setStatus(status);
        return b;
    }

    private static TaggerTaggingTaskDO task(String taskType) {
        TaggerTaggingTaskDO t = new TaggerTaggingTaskDO();
        t.setId(TASK_ID);
        t.setTaskType(taskType);
        t.setStatus(TaggerTaskStatusEnum.RUNNING.name());
        return t;
    }
}

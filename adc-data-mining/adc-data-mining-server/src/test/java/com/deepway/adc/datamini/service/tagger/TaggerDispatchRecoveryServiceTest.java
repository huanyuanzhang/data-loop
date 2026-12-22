package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagGapDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerDispatchBatchDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerTaggingTaskDO;
import com.deepway.adc.datamini.enums.TaggerDispatchBatchStatusEnum;
import com.deepway.adc.datamini.enums.TaggerTaskStatusEnum;
import com.deepway.adc.datamini.enums.TaggerTaskTypeEnum;
import com.deepway.adc.datamini.repository.TaggerClipTagGapRepository;
import com.deepway.adc.datamini.repository.TaggerDispatchBatchRepository;
import com.deepway.adc.datamini.repository.TaggerTaggingTaskRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.util.List;

import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * 发起异常收尾单元测试（P0-03）：
 * 无 source_task_id 或 CAS 认领失败即安全跳过；REALTIME 实例认领成功则批次置 FAILED、缺口归失败、
 * 任务收尾为 COMPLETED_WITH_ERRORS；补扫作业行分段未必扫完，不在此终结任务。
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class TaggerDispatchRecoveryServiceTest {

    private static final Long BATCH_ID = 5L;
    private static final Long TASK_ID = 9L;

    @Mock
    private TaggerDispatchBatchRepository dispatchBatchRepository;
    @Mock
    private TaggerClipTagGapRepository clipTagGapRepository;
    @Mock
    private TaggerTaggingTaskRepository taggingTaskRepository;

    private TaggerDispatchRecoveryService service;

    @BeforeEach
    void setUp() {
        service = new TaggerDispatchRecoveryService(dispatchBatchRepository, clipTagGapRepository,
                taggingTaskRepository);
    }

    private TaggerDispatchBatchDO batch(Long sourceTaskId) {
        TaggerDispatchBatchDO b = new TaggerDispatchBatchDO();
        b.setId(BATCH_ID);
        b.setSourceTaskId(sourceTaskId);
        return b;
    }

    @Test
    void 无sourceTaskId_直接跳过_不认领() {
        service.recover(batch(null));

        verify(dispatchBatchRepository, never()).claimRecovery(anyLong());
        verifyNoInteractions(clipTagGapRepository, taggingTaskRepository);
    }

    @Test
    void CAS认领失败_跳过收尾() {
        when(dispatchBatchRepository.claimRecovery(BATCH_ID)).thenReturn(0);

        service.recover(batch(TASK_ID));

        verify(dispatchBatchRepository, never()).markDispatchState(anyLong(), anyString(), anyString());
        verify(dispatchBatchRepository, never()).updateStatus(anyLong(), anyString(), anyString());
        verifyNoInteractions(clipTagGapRepository, taggingTaskRepository);
    }

    @Test
    void 认领成功_REALTIME实例_批次置FAILED_缺口归失败_任务带错收尾() {
        when(dispatchBatchRepository.claimRecovery(BATCH_ID)).thenReturn(1);
        when(taggingTaskRepository.selectById(TASK_ID)).thenReturn(task(TaggerTaskTypeEnum.REALTIME.name()));
        TaggerClipTagGapDO g1 = gap(101L, "c1", 7L);
        TaggerClipTagGapDO g2 = gap(102L, "c2", 8L);
        when(clipTagGapRepository.selectByTaskId(TASK_ID)).thenReturn(List.of(g1, g2));

        service.recover(batch(TASK_ID));

        verify(dispatchBatchRepository).markDispatchState(eq(BATCH_ID), eq("FAILED"), anyString());
        verify(dispatchBatchRepository).updateStatus(BATCH_ID,
                TaggerDispatchBatchStatusEnum.BUILDING.name(), TaggerDispatchBatchStatusEnum.FAILED.name());
        // 按 gap 主键精确标记（UK 含 target_version 后不得按 (clip, tagger) 粗粒度改写）
        verify(clipTagGapRepository).markFailedById(101L);
        verify(clipTagGapRepository).markFailedById(102L);
        verify(taggingTaskRepository).finish(TASK_ID,
                TaggerTaskStatusEnum.RUNNING.name(), TaggerTaskStatusEnum.COMPLETED_WITH_ERRORS.name());
    }

    @Test
    void 认领成功_补扫作业行_批次与缺口收尾但任务不终结() {
        when(dispatchBatchRepository.claimRecovery(BATCH_ID)).thenReturn(1);
        when(taggingTaskRepository.selectById(TASK_ID)).thenReturn(task(TaggerTaskTypeEnum.BACKFILL.name()));
        TaggerClipTagGapDO g1 = gap(101L, "c1", 7L);
        when(clipTagGapRepository.selectByTaskId(TASK_ID)).thenReturn(List.of(g1));

        service.recover(batch(TASK_ID));

        verify(dispatchBatchRepository).markDispatchState(eq(BATCH_ID), eq("FAILED"), anyString());
        verify(dispatchBatchRepository).updateStatus(BATCH_ID,
                TaggerDispatchBatchStatusEnum.BUILDING.name(), TaggerDispatchBatchStatusEnum.FAILED.name());
        verify(clipTagGapRepository).markFailedById(101L);
        // 作业行分段未扫完，终态由补扫巡检在全部分段 DONE 后判定，不在此直接收尾
        verify(taggingTaskRepository, never()).finish(anyLong(), anyString(), anyString());
    }

    @Test
    void 认领成功_任务已不存在_不终结() {
        when(dispatchBatchRepository.claimRecovery(BATCH_ID)).thenReturn(1);
        when(taggingTaskRepository.selectById(TASK_ID)).thenReturn(null);

        service.recover(batch(TASK_ID));

        verify(taggingTaskRepository, never()).finish(anyLong(), anyString(), anyString());
    }

    private static TaggerClipTagGapDO gap(Long id, String clipNo, Long taggerId) {
        TaggerClipTagGapDO g = new TaggerClipTagGapDO();
        g.setId(id);
        g.setClipNo(clipNo);
        g.setTaggerId(taggerId);
        g.setTargetVersion("v1.0");
        return g;
    }

    private static TaggerTaggingTaskDO task(String taskType) {
        TaggerTaggingTaskDO t = new TaggerTaggingTaskDO();
        t.setId(TASK_ID);
        t.setTaskType(taskType);
        t.setStatus(TaggerTaskStatusEnum.RUNNING.name());
        return t;
    }
}

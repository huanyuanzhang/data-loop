package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagGapDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerTaggingTaskDO;
import com.deepway.adc.datamini.repository.TaggerBackfillSegmentRepository;
import com.deepway.adc.datamini.enums.TaggerTaskEndReasonEnum;
import com.deepway.adc.datamini.enums.TaggerTaskStatusEnum;
import com.deepway.adc.datamini.repository.TaggerClipTagGapRepository;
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
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * TaggerJobLifecycleService 单元测试（从 TaggerBackfillTaskService 抽出的终态收敛事务服务）：
 * <ul>
 *   <li>tryComplete：终态二分（COMPLETED / COMPLETED_WITH_ERRORS）与执行权释放</li>
 *   <li>terminateVersionSuperseded：版本落后批量终结（gap 置失败、停扫、任务收尾）</li>
 * </ul>
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class TaggerJobLifecycleServiceTest {

    @Mock private TaggerTaggingTaskRepository taggingTaskRepository;
    @Mock private TaggerClipTagGapRepository clipTagGapRepository;
    @Mock private TaggerBackfillSegmentRepository backfillSegmentRepository;
    @Mock private TaggerPipelineRunRefRepository pipelineRunRefRepository;

    @InjectMocks private TaggerJobLifecycleService service;

    // ============ tryComplete 终态判定（D-04） ============

    @Test
    void tryComplete_无遗留gap_置COMPLETED并释放执行权() {
        TaggerTaggingTaskDO task = runningTask(10L);
        when(backfillSegmentRepository.countUnfinished(10L)).thenReturn(0L);
        when(pipelineRunRefRepository.countInflightByTask(10L)).thenReturn(0L);
        when(clipTagGapRepository.selectByTaskId(10L)).thenReturn(List.of());
        when(taggingTaskRepository.finish(10L, TaggerTaskStatusEnum.RUNNING.name(),
                TaggerTaskStatusEnum.COMPLETED.name())).thenReturn(1);

        service.tryComplete(task);

        verify(taggingTaskRepository).finish(10L, TaggerTaskStatusEnum.RUNNING.name(),
                TaggerTaskStatusEnum.COMPLETED.name());
        verify(clipTagGapRepository).releaseNonInflightByTask(10L);
    }

    @Test
    void tryComplete_有遗留gap_置COMPLETED_WITH_ERRORS() {
        TaggerTaggingTaskDO task = runningTask(10L);
        when(backfillSegmentRepository.countUnfinished(10L)).thenReturn(0L);
        when(pipelineRunRefRepository.countInflightByTask(10L)).thenReturn(0L);
        TaggerClipTagGapDO gap = new TaggerClipTagGapDO();
        gap.setId(1L);
        when(clipTagGapRepository.selectByTaskId(10L)).thenReturn(List.of(gap));
        when(taggingTaskRepository.finishWithReason(eq(10L), eq(TaggerTaskStatusEnum.RUNNING.name()),
                eq(TaggerTaskStatusEnum.COMPLETED_WITH_ERRORS.name()), eq(null))).thenReturn(1);

        service.tryComplete(task);

        verify(taggingTaskRepository).finishWithReason(10L, TaggerTaskStatusEnum.RUNNING.name(),
                TaggerTaskStatusEnum.COMPLETED_WITH_ERRORS.name(), null);
        verify(clipTagGapRepository).releaseNonInflightByTask(10L);
    }

    @Test
    void tryComplete_有未完成分段_不终结() {
        TaggerTaggingTaskDO task = runningTask(10L);
        when(backfillSegmentRepository.countUnfinished(10L)).thenReturn(2L);

        service.tryComplete(task);

        verify(taggingTaskRepository, never()).finish(anyLong(), any(), any());
        verify(clipTagGapRepository, never()).releaseNonInflightByTask(anyLong());
    }

    @Test
    void tryComplete_有在途run_不终结() {
        TaggerTaggingTaskDO task = runningTask(10L);
        when(backfillSegmentRepository.countUnfinished(10L)).thenReturn(0L);
        when(pipelineRunRefRepository.countInflightByTask(10L)).thenReturn(1L);

        service.tryComplete(task);

        verify(taggingTaskRepository, never()).finish(anyLong(), any(), any());
        verify(clipTagGapRepository, never()).releaseNonInflightByTask(anyLong());
    }

    @Test
    void tryComplete_CAS失败_不释放执行权() {
        TaggerTaggingTaskDO task = runningTask(10L);
        when(backfillSegmentRepository.countUnfinished(10L)).thenReturn(0L);
        when(pipelineRunRefRepository.countInflightByTask(10L)).thenReturn(0L);
        when(clipTagGapRepository.selectByTaskId(10L)).thenReturn(List.of());
        when(taggingTaskRepository.finish(anyLong(), any(), any())).thenReturn(0);

        service.tryComplete(task);

        verify(clipTagGapRepository, never()).releaseNonInflightByTask(anyLong());
    }

    // ============ terminateVersionSuperseded（版本落后批量终结） ============

    @Test
    void terminateVersionSuperseded_正常终结_gap置失败_任务COMPLETED_WITH_ERRORS() {
        TaggerTaggingTaskDO task = runningTask(10L);
        when(backfillSegmentRepository.selectByTaskId(10L)).thenReturn(List.of());
        when(taggingTaskRepository.finishWithReason(eq(10L), eq(TaggerTaskStatusEnum.RUNNING.name()),
                eq(TaggerTaskStatusEnum.COMPLETED_WITH_ERRORS.name()),
                eq(TaggerTaskEndReasonEnum.VERSION_SUPERSEDED.name()))).thenReturn(1);

        service.terminateVersionSuperseded(task);

        verify(clipTagGapRepository).batchMarkFailedNonInflightByTask(10L);
        verify(taggingTaskRepository).finishWithReason(10L, TaggerTaskStatusEnum.RUNNING.name(),
                TaggerTaskStatusEnum.COMPLETED_WITH_ERRORS.name(), TaggerTaskEndReasonEnum.VERSION_SUPERSEDED.name());
    }

    @Test
    void terminateVersionSuperseded_CAS失败_不抛异常() {
        TaggerTaggingTaskDO task = runningTask(10L);
        when(backfillSegmentRepository.selectByTaskId(10L)).thenReturn(List.of());
        when(taggingTaskRepository.finishWithReason(anyLong(), any(), any(), any())).thenReturn(0);

        // CAS 失败时只 warn 不抛异常
        service.terminateVersionSuperseded(task);

        verify(clipTagGapRepository).batchMarkFailedNonInflightByTask(10L);
    }

    private static TaggerTaggingTaskDO runningTask(Long id) {
        TaggerTaggingTaskDO task = new TaggerTaggingTaskDO();
        task.setId(id);
        task.setStatus(TaggerTaskStatusEnum.RUNNING.name());
        task.setTaggerId(1L);
        task.setTargetVersion("v1.0");
        return task;
    }
}

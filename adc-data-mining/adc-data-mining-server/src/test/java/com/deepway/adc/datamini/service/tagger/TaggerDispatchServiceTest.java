package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagGapDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerDispatchBatchDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerTaggingTaskDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerVersionDO;
import com.deepway.adc.datamini.enums.TaggerDispatchStateEnum;
import com.deepway.adc.datamini.enums.TaggerStatusEnum;
import com.deepway.adc.datamini.enums.TaggerTaskTypeEnum;
import com.deepway.adc.datamini.repository.TaggerRepository;
import com.deepway.adc.datamini.repository.TaggerVersionRepository;
import com.deepway.adc.datamini.enums.TaggerTaskStatusEnum;
import com.deepway.adc.datamini.repository.ClipRepository;
import com.deepway.adc.datamini.repository.TaggerClipTagGapRepository;
import com.deepway.adc.datamini.repository.TaggerClipTagStatusRepository;
import com.deepway.adc.datamini.repository.TaggerDispatchBatchRepository;
import com.deepway.adc.datamini.repository.TaggerPipelineRunRefRepository;
import com.deepway.adc.datamini.repository.TaggerTaggingTaskRepository;
import com.deepway.adc.datamini.service.support.TaggerAccumulateWindowLock;
import com.deepway.adc.datamini.service.tagger.platform.HttpPipelinePlatformClient;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 发起服务单元测试（§5.3 并发防护：窗口锁内关窗 + 快照，非 READY 快速跳过，异常补偿重开窗口）
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class TaggerDispatchServiceTest {

    private static final Long TASK_ID = 9L;

    @Mock
    private TaggerTaggingTaskRepository taggingTaskRepository;
    @Mock
    private ClipRepository clipRepository;
    @Mock
    private TaggerClipTagGapRepository clipTagGapRepository;
    @Mock
    private TaggerRepository taggerRepository;
    @Mock
    private TaggerVersionRepository taggerVersionRepository;
    @Mock
    private TaggerDispatchBatchRepository dispatchBatchRepository;
    @Mock
    private TaggerPipelineRunRefRepository pipelineRunRefRepository;
    @Mock
    private TaggerClipTagStatusRepository clipTagStatusRepository;
    @Mock
    private HttpPipelinePlatformClient platformClient;
    @Mock
    private TaggerTaskStateTxService taskStateTxService;
    @Mock
    private RedissonClient redissonClient;
    @Mock
    private RLock windowLock;

    private TaggerDispatchService dispatchService;

    @BeforeEach
    void setUp() throws Exception {
        when(redissonClient.getLock(eq(TaggerAccumulateWindowLock.LOCK_KEY))).thenReturn(windowLock);
        when(windowLock.tryLock(anyLong(), anyLong(), any())).thenReturn(true);
        // 持锁判定打桩：mock 默认 false 会导致 finally 跳过 unlock
        when(windowLock.isHeldByCurrentThread()).thenReturn(true);
        dispatchService = new TaggerDispatchService(taggingTaskRepository, clipRepository, clipTagGapRepository,
                taggerRepository, taggerVersionRepository, dispatchBatchRepository, pipelineRunRefRepository,
                clipTagStatusRepository, platformClient, taskStateTxService,
                new TaggerAccumulateWindowLock(redissonClient));
    }

    private static TaggerTaggingTaskDO task(String status) {
        TaggerTaggingTaskDO task = new TaggerTaggingTaskDO();
        task.setId(TASK_ID);
        task.setStatus(status);
        return task;
    }

    @Test
    void 实例非READY_锁内快速跳过_不关窗不取快照() {
        when(taggingTaskRepository.selectById(TASK_ID)).thenReturn(task(TaggerTaskStatusEnum.RUNNING.name()));

        dispatchService.dispatchInstance(TASK_ID);

        verify(taskStateTxService, never()).closeReadyWindow(anyLong());
        verify(clipTagGapRepository, never()).selectByTaskId(anyLong());
        verify(taskStateTxService, never()).reopenWindow(anyLong());
    }

    @Test
    void 并发已关窗_CAS失败_跳过发起() {
        when(taggingTaskRepository.selectById(TASK_ID)).thenReturn(task(TaggerTaskStatusEnum.READY.name()));
        when(taskStateTxService.closeReadyWindow(TASK_ID)).thenReturn(false);

        dispatchService.dispatchInstance(TASK_ID);

        verify(clipTagGapRepository, never()).selectByTaskId(anyLong());
        verify(taskStateTxService, never()).reopenWindow(anyLong());
    }

    @Test
    void 关窗后无可发起缺口_缺口释放回池_实例直接收尾() {
        when(taggingTaskRepository.selectById(TASK_ID)).thenReturn(task(TaggerTaskStatusEnum.READY.name()));
        when(taskStateTxService.closeReadyWindow(TASK_ID)).thenReturn(true);
        TaggerClipTagGapDO gap = new TaggerClipTagGapDO();
        gap.setClipNo("c1");
        gap.setTaggerId(7L);
        gap.setTaskId(TASK_ID);
        when(clipTagGapRepository.selectByTaskId(TASK_ID)).thenReturn(List.of(gap));
        // tagger 不存在 → 校验不通过 → 缺口释放回池 → 无可发起缺口 → RUNNING→COMPLETED 收尾
        when(taggerRepository.selectById(7L)).thenReturn(null);

        dispatchService.dispatchInstance(TASK_ID);

        verify(clipTagGapRepository).release("c1", 7L, TASK_ID);
        verify(taggingTaskRepository).finish(TASK_ID, TaggerTaskStatusEnum.RUNNING.name(),
                TaggerTaskStatusEnum.COMPLETED.name());
        verify(taskStateTxService, never()).reopenWindow(anyLong());
    }

    @Test
    void 关窗后主流程异常_补偿重开窗口并重抛() {
        when(taggingTaskRepository.selectById(TASK_ID)).thenReturn(task(TaggerTaskStatusEnum.READY.name()));
        when(taskStateTxService.closeReadyWindow(TASK_ID)).thenReturn(true);
        RuntimeException dbError = new RuntimeException("db down");
        when(clipTagGapRepository.selectByTaskId(TASK_ID)).thenThrow(dbError);

        RuntimeException thrown = assertThrows(RuntimeException.class,
                () -> dispatchService.dispatchInstance(TASK_ID));

        assertSame(dbError, thrown);
        verify(taskStateTxService).reopenWindow(TASK_ID);
    }

    @Test
    void 作业行整页被平台拒绝_缺口记FAILED并补计发起失败次数() {
        TaggerTaggingTaskDO task = task(TaggerTaskStatusEnum.RUNNING.name());
        task.setTaskType(TaggerTaskTypeEnum.BACKFILL.name());
        task.setTaggerId(7L);
        task.setTargetVersion("v1.0");
        TaggerDO tagger = new TaggerDO();
        tagger.setId(7L);
        tagger.setTaggerCode("weather");
        tagger.setStatus(TaggerStatusEnum.ONLINE.name());
        tagger.setPipelineId("p1");
        when(taggerRepository.selectById(7L)).thenReturn(tagger);
        TaggerVersionDO active = new TaggerVersionDO();
        active.setVersion("v1.0");
        when(taggerVersionRepository.selectActiveByTaggerId(7L)).thenReturn(active);
        doAnswer(inv -> {
            TaggerDispatchBatchDO b = inv.getArgument(0);
            b.setId(5L);
            return 1;
        }).when(dispatchBatchRepository).insertIgnore(any());
        when(dispatchBatchRepository.markDispatchSending(5L)).thenReturn(1);
        TaggerDispatchBatchDO rejected = new TaggerDispatchBatchDO();
        rejected.setId(5L);
        rejected.setDispatchState(TaggerDispatchStateEnum.FAILED.name());
        when(dispatchBatchRepository.selectById(5L)).thenReturn(rejected);
        when(platformClient.dispatch(any())).thenReturn(
                new HttpPipelinePlatformClient.DispatchResult(false, null, "rejected", "REJECTED"));
        TaggerClipTagGapDO gap = new TaggerClipTagGapDO();
        gap.setId(101L);
        gap.setClipNo("c1");
        gap.setTaggerId(7L);
        gap.setTargetVersion("v1.0");

        TaggerDispatchService.JobDispatchOutcome outcome = dispatchService.dispatchJobPage(task, List.of(gap), 0);

        assertSame(TaggerDispatchService.JobDispatchOutcome.DISPATCHED, outcome);
        verify(clipTagGapRepository).markFailedById(101L);
    }

    // ============ MANUAL RETRY 跨 tagger 单任务发起 ============

    @Test
    void MANUAL_RETRY跨tagger同pipeline单组发起() {
        TaggerTaggingTaskDO task = task(TaggerTaskStatusEnum.RUNNING.name());
        task.setTaskType(TaggerTaskTypeEnum.RETRY.name());
        // 跨 tagger 单任务：tagger_id / target_version 均 NULL
        TaggerClipTagGapDO g1 = gap(101L, "c1", 7L);
        TaggerClipTagGapDO g2 = gap(102L, "c2", 8L);
        stubTaggerOnline(7L, "weather", "p1");
        stubTaggerOnline(8L, "vision", "p1");
        stubBatchInsert(5L);
        when(platformClient.dispatch(any())).thenReturn(
                new HttpPipelinePlatformClient.DispatchResult(true, "run-1", null, "ACCEPTED"));

        TaggerDispatchService.JobDispatchOutcome outcome =
                dispatchService.dispatchManualRetryTask(task, List.of(g1, g2));

        // 同 pipeline 两 tagger 归并一组 → 平台一次 run；两 (clip, tagger) 均置 DISPATCHED
        assertSame(TaggerDispatchService.JobDispatchOutcome.DISPATCHED, outcome);
        verify(platformClient).dispatch(any());
        verify(clipTagStatusRepository).upsertDispatched("c1", 7L, "v1.0", "run-1");
        verify(clipTagStatusRepository).upsertDispatched("c2", 8L, "v1.0", "run-1");
        verify(dispatchBatchRepository).updateStatus(eq(5L), any(), eq(
                com.deepway.adc.datamini.enums.TaggerDispatchBatchStatusEnum.DISPATCHED.name()));
        verify(clipTagGapRepository, never()).markFailedById(anyLong());
        verify(taggingTaskRepository, never()).finish(anyLong(), any(), any());
    }

    @Test
    void MANUAL_RETRY部分tagger校验不通过_释放后其余照发() {
        TaggerTaggingTaskDO task = task(TaggerTaskStatusEnum.RUNNING.name());
        task.setTaskType(TaggerTaskTypeEnum.RETRY.name());
        TaggerClipTagGapDO g1 = gap(101L, "c1", 7L);
        TaggerClipTagGapDO g2 = gap(102L, "c2", 8L);
        stubTaggerOnline(7L, "weather", "p1");
        // tagger 8 下线 → 校验不通过释放回池，其余 tagger 照常发起
        TaggerDO offline = new TaggerDO();
        offline.setId(8L);
        offline.setStatus("OFFLINE");
        when(taggerRepository.selectById(8L)).thenReturn(offline);
        stubBatchInsert(5L);
        when(platformClient.dispatch(any())).thenReturn(
                new HttpPipelinePlatformClient.DispatchResult(true, "run-1", null, "ACCEPTED"));

        TaggerDispatchService.JobDispatchOutcome outcome =
                dispatchService.dispatchManualRetryTask(task, List.of(g1, g2));

        assertSame(TaggerDispatchService.JobDispatchOutcome.DISPATCHED, outcome);
        verify(clipTagGapRepository).release("c2", 8L, TASK_ID);
        verify(clipTagStatusRepository).upsertDispatched("c1", 7L, "v1.0", "run-1");
        verify(clipTagStatusRepository, never()).upsertDispatched(eq("c2"), anyLong(), any(), any());
    }

    // ============ 辅助 ============

    private static TaggerClipTagGapDO gap(Long id, String clipNo, Long taggerId) {
        TaggerClipTagGapDO gap = new TaggerClipTagGapDO();
        gap.setId(id);
        gap.setClipNo(clipNo);
        gap.setTaggerId(taggerId);
        gap.setTaskId(TASK_ID);
        return gap;
    }

    private void stubTaggerOnline(long taggerId, String taggerCode, String pipelineId) {
        TaggerDO tagger = new TaggerDO();
        tagger.setId(taggerId);
        tagger.setTaggerCode(taggerCode);
        tagger.setStatus(TaggerStatusEnum.ONLINE.name());
        tagger.setPipelineId(pipelineId);
        when(taggerRepository.selectById(taggerId)).thenReturn(tagger);
        TaggerVersionDO active = new TaggerVersionDO();
        active.setVersion("v1.0");
        when(taggerVersionRepository.selectActiveByTaggerId(taggerId)).thenReturn(active);
    }

    private void stubBatchInsert(long batchId) {
        doAnswer(inv -> {
            TaggerDispatchBatchDO b = inv.getArgument(0);
            b.setId(batchId);
            return 1;
        }).when(dispatchBatchRepository).insertIgnore(any());
        when(dispatchBatchRepository.markDispatchSending(batchId)).thenReturn(1);
        TaggerDispatchBatchDO batch = new TaggerDispatchBatchDO();
        batch.setId(batchId);
        when(dispatchBatchRepository.selectById(batchId)).thenReturn(batch);
    }
}

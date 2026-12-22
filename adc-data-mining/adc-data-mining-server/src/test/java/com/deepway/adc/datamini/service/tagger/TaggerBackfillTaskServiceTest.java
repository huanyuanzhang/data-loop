package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.config.TaggerProperties;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerBackfillProgressRespVO;
import com.deepway.adc.datamini.dal.dataobject.TaggerBackfillSegmentDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagGapDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerDispatchBatchDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerTaggingTaskDO;
import com.deepway.adc.datamini.repository.TaggerBackfillSegmentRepository;
import com.deepway.adc.datamini.repository.TaggerRepository;
import com.deepway.adc.datamini.repository.TaggerVersionRepository;
import com.deepway.adc.datamini.enums.TaggerSegmentStatusEnum;
import com.deepway.adc.datamini.enums.TaggerStatusEnum;
import com.deepway.adc.datamini.enums.TaggerTaskStatusEnum;
import com.deepway.adc.datamini.repository.TaggerClipTagGapRepository;
import com.deepway.adc.datamini.repository.TaggerClipTagHistoryRepository;
import com.deepway.adc.datamini.repository.TaggerDispatchBatchRepository;
import com.deepway.adc.datamini.repository.TaggerPipelineRunRefRepository;
import com.deepway.adc.datamini.repository.TaggerTaggingTaskRepository;
import com.deepway.adc.datamini.service.dto.tagger.TaggerBackfillHistoryStatsBO;
import com.deepway.adc.datamini.service.dto.tagger.TaggerFailedGapGroupBO;
import com.deepway.adc.framework.common.exception.ServiceException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import org.mockito.ArgumentCaptor;

/**
 * TaggerBackfillTaskService 单元测试（D-04 / D-05 / D-06 / 进度展示）：
 * <ul>
 *   <li>calcSegmentProgress：纯逻辑分段进度近似估算</li>
 *   <li>createBackfillTask：前置校验 + 冻结分母 + 无可认领即完成</li>
 *   <li>getProgress：进度综合视图组装</li>
 * </ul>
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class TaggerBackfillTaskServiceTest {

    @Mock private TaggerTaggingTaskRepository taggingTaskRepository;
    @Mock private TaggerClipTagGapRepository clipTagGapRepository;
    @Mock private TaggerClipTagHistoryRepository clipTagHistoryRepository;
    @Mock private TaggerBackfillSegmentRepository backfillSegmentRepository;
    @Mock private TaggerPipelineRunRefRepository pipelineRunRefRepository;
    @Mock private TaggerDispatchBatchRepository dispatchBatchRepository;
    @Mock private TaggerRepository taggerRepository;
    @Mock private TaggerVersionRepository taggerVersionRepository;
    @Mock private TaggerDispatchService dispatchService;
    @Mock private TaggerJobLifecycleService jobLifecycleService;

    private TaggerBackfillTaskService service;

    @BeforeEach
    void setUp() {
        // insertJobTask mock：模拟 MyBatis 自增主键回填
        doAnswer(inv -> {
            TaggerTaggingTaskDO t = inv.getArgument(0);
            t.setId(100L);
            return 1;
        }).when(taggingTaskRepository).insertJobTask(any());

        service = new TaggerBackfillTaskService(new TaggerProperties(), taggingTaskRepository, clipTagGapRepository,
                clipTagHistoryRepository, backfillSegmentRepository, pipelineRunRefRepository, dispatchBatchRepository,
                taggerRepository, taggerVersionRepository, dispatchService, jobLifecycleService);
    }

    // ============ calcSegmentProgress 纯逻辑测试 ============

    @Test
    void calcSegmentProgress_DONE段返回100() {
        TaggerBackfillSegmentDO seg = segment(0L, 50000L, 25000L, TaggerSegmentStatusEnum.DONE.name());
        assertEquals(100.0, TaggerBackfillTaskService.calcSegmentProgress(seg));
    }

    @Test
    void calcSegmentProgress_PENDING段返回0() {
        TaggerBackfillSegmentDO seg = segment(0L, 50000L, 0L, TaggerSegmentStatusEnum.PENDING.name());
        assertEquals(0.0, TaggerBackfillTaskService.calcSegmentProgress(seg));
    }

    @Test
    void calcSegmentProgress_RUNNING段游标在中点() {
        TaggerBackfillSegmentDO seg = segment(0L, 50000L, 25000L, TaggerSegmentStatusEnum.RUNNING.name());
        assertEquals(50.0, TaggerBackfillTaskService.calcSegmentProgress(seg));
    }

    @Test
    void calcSegmentProgress_RUNNING段游标在起点() {
        TaggerBackfillSegmentDO seg = segment(0L, 50000L, 0L, TaggerSegmentStatusEnum.RUNNING.name());
        assertEquals(0.0, TaggerBackfillTaskService.calcSegmentProgress(seg));
    }

    @Test
    void calcSegmentProgress_RUNNING段游标到末尾() {
        TaggerBackfillSegmentDO seg = segment(0L, 50000L, 50000L, TaggerSegmentStatusEnum.RUNNING.name());
        assertEquals(100.0, TaggerBackfillTaskService.calcSegmentProgress(seg));
    }

    @Test
    void calcSegmentProgress_空段_seqFrom等于seqTo() {
        TaggerBackfillSegmentDO seg = segment(100L, 100L, 100L, TaggerSegmentStatusEnum.RUNNING.name());
        assertEquals(100.0, TaggerBackfillTaskService.calcSegmentProgress(seg));
    }

    @Test
    void calcSegmentProgress_cursor为null视同seqFrom() {
        TaggerBackfillSegmentDO seg = segment(0L, 50000L, null, TaggerSegmentStatusEnum.RUNNING.name());
        assertEquals(0.0, TaggerBackfillTaskService.calcSegmentProgress(seg));
    }

    // ============ createBackfillTask 前置校验 ============

    @Test
    void createBackfillTask_tagger不存在_抛异常() {
        when(taggerRepository.selectById(99L)).thenReturn(null);
        assertThrows(ServiceException.class, () ->
                service.createBackfillTask(99L, "BACKFILL", "MANUAL", null, null, null, "test"));
    }

    @Test
    void createBackfillTask_tagger未上线_抛异常() {
        TaggerDO tagger = new TaggerDO();
        tagger.setId(1L);
        tagger.setStatus("OFFLINE");
        tagger.setTaggerCode("t1");
        when(taggerRepository.selectById(1L)).thenReturn(tagger);
        assertThrows(ServiceException.class, () ->
                service.createBackfillTask(1L, "BACKFILL", "MANUAL", null, null, null, "test"));
    }

    @Test
    void createBackfillTask_无ACTIVE版本_抛异常() {
        TaggerDO tagger = onlineTagger(1L);
        when(taggerRepository.selectById(1L)).thenReturn(tagger);
        assertThrows(ServiceException.class, () ->
                service.createBackfillTask(1L, "BACKFILL", "MANUAL", null, null, null, "test"));
    }

    @Test
    void createBackfillTask_非法taskType_抛异常() {
        assertThrows(ServiceException.class, () ->
                service.createBackfillTask(1L, "INVALID_TYPE", "MANUAL", null, null, null, "test"));
    }

    @Test
    void createBackfillTask_无可认领缺口_任务直接完成() {
        TaggerDO tagger = onlineTagger(1L);
        tagger.setVersionNo("v1.0");
        when(taggerRepository.selectById(1L)).thenReturn(tagger);
        when(clipTagGapRepository.selectMaxClaimableId(1L, "v1.0")).thenReturn(null);

        service.createBackfillTask(1L, "BACKFILL", "MANUAL", null, null, null, "test");

        verify(taggingTaskRepository).finish(anyLong(), eq(TaggerTaskStatusEnum.RUNNING.name()),
                eq(TaggerTaskStatusEnum.COMPLETED.name()));
        verify(backfillSegmentRepository, never()).insertIgnore(any());
    }

    @Test
    void createBackfillTask_正常创建_有分段() {
        TaggerDO tagger = onlineTagger(1L);
        tagger.setVersionNo("v1.0");
        when(taggerRepository.selectById(1L)).thenReturn(tagger);
        when(clipTagGapRepository.selectMaxClaimableId(1L, "v1.0")).thenReturn(5000L);

        service.createBackfillTask(1L, "BACKFILL", "MANUAL", 50, null, 300, "test");

        verify(backfillSegmentRepository).insertIgnore(any());
        verify(taggingTaskRepository, never()).finish(anyLong(), any(), any());
    }

    // ============ createBackfillTaskWithGapSpan 条件导入扇出重载（D-04 冻结分母=本批插入缺口 id 跨度） ============

    @Test
    void createBackfillTaskWithGapSpan_冻结传入跨度_不查无主池() {
        TaggerDO tagger = onlineTagger(1L);
        tagger.setVersionNo("v1.0");
        when(taggerRepository.selectById(1L)).thenReturn(tagger);

        Long taskId = service.createBackfillTaskWithGapSpan(1L, "MANUAL", null, null, null, "test", 100L, 200L);

        assertEquals(100L, taskId);
        ArgumentCaptor<TaggerBackfillSegmentDO> captor = ArgumentCaptor.forClass(TaggerBackfillSegmentDO.class);
        verify(backfillSegmentRepository).insertIgnore(captor.capture());
        TaggerBackfillSegmentDO segment = captor.getValue();
        assertEquals(100L, segment.getTaskId());
        assertEquals(100L, segment.getSeqFrom());
        assertEquals(200L, segment.getSeqTo());
        assertEquals(99L, segment.getCursor());
        // 跨度由调用方传入：不查无主池 min/max
        verify(clipTagGapRepository, never()).selectMaxClaimableId(anyLong(), anyString());
        verify(clipTagGapRepository, never()).selectMinClaimableId(anyLong(), anyString());
        verify(taggingTaskRepository, never()).finish(anyLong(), any(), any());
    }

    @Test
    void createBackfillTaskWithGapSpan_tagger不可用_抛异常() {
        when(taggerRepository.selectById(1L)).thenReturn(null);
        assertThrows(ServiceException.class, () ->
                service.createBackfillTaskWithGapSpan(1L, "MANUAL", null, null, null, "test", 1L, 2L));
    }

    @Test
    void createBackfillTaskWithGapSpan_无ACTIVE版本_抛异常() {
        TaggerDO tagger = onlineTagger(1L);
        when(taggerRepository.selectById(1L)).thenReturn(tagger);
        assertThrows(ServiceException.class, () ->
                service.createBackfillTaskWithGapSpan(1L, "MANUAL", null, null, null, "test", 1L, 2L));
    }

    // ============ getProgress 组装测试 ============

    @Test
    void getProgress_任务不存在_返回null() {
        when(taggingTaskRepository.selectById(999L)).thenReturn(null);
        assertNull(service.getProgress(999L));
    }

    @Test
    void getProgress_正常组装() {
        TaggerTaggingTaskDO task = new TaggerTaggingTaskDO();
        task.setId(1L);
        task.setTaskType("BACKFILL");
        task.setTriggerMode("MANUAL");
        task.setStatus(TaggerTaskStatusEnum.RUNNING.name());
        task.setTaggerId(10L);
        task.setTargetVersion("v1.0");
        when(taggingTaskRepository.selectById(1L)).thenReturn(task);

        TaggerBackfillSegmentDO seg1 = segment(0L, 10000L, 10000L, TaggerSegmentStatusEnum.DONE.name());
        seg1.setId(1L);
        seg1.setSegmentNo(1);
        TaggerBackfillSegmentDO seg2 = segment(10001L, 20000L, 15000L, TaggerSegmentStatusEnum.RUNNING.name());
        seg2.setId(2L);
        seg2.setSegmentNo(2);
        when(backfillSegmentRepository.selectByTaskId(1L)).thenReturn(List.of(seg1, seg2));

        when(clipTagGapRepository.countByTaskId(1L)).thenReturn(42L);
        when(pipelineRunRefRepository.countInflightByTask(1L)).thenReturn(2L);

        TaggerBackfillHistoryStatsBO stats = new TaggerBackfillHistoryStatsBO();
        stats.setAttemptCount(120L);
        stats.setSuccessCount(115L);
        stats.setFailedCount(5L);
        when(clipTagHistoryRepository.selectStatsBySourceTaskId(1L)).thenReturn(stats);

        TaggerDispatchBatchDO batch1 = new TaggerDispatchBatchDO();
        batch1.setStatus("SETTLED");
        TaggerDispatchBatchDO batch2 = new TaggerDispatchBatchDO();
        batch2.setStatus("DISPATCHED");
        when(dispatchBatchRepository.selectByTaskId(1L)).thenReturn(List.of(batch1, batch2));

        TaggerBackfillProgressRespVO vo = service.getProgress(1L);

        assertNotNull(vo);
        assertEquals(1L, vo.getTaskId());
        assertEquals("BACKFILL", vo.getTaskType());
        assertEquals("RUNNING", vo.getStatus());
        assertEquals(2, vo.getTotalSegments());
        assertEquals(1, vo.getCompletedSegments());
        assertEquals(42L, vo.getRemainingGapCount());
        assertEquals(2L, vo.getInflightRunCount());
        assertEquals(2, vo.getDispatchedBatchCount());
        assertEquals(1, vo.getSettledBatchCount());
        // 进度统计取自 history（D-04）：累计尝试/成功/失败
        assertEquals(120L, vo.getCumulativeAttemptCount());
        assertEquals(115L, vo.getCumulativeSuccessCount());
        assertEquals(5L, vo.getCumulativeFailedCount());
        // 分段进度：seg1=DONE→100%, seg2 cursor=15000 range=10001~20000
        assertEquals(100.0, vo.getSegments().get(0).getProgressPercent());
    }

    // ============ close / 定向移交（D-05 定向原子协议） ============

    @Test
    void close_默认无移交_释放并CLOSED() {
        TaggerTaggingTaskDO task = pausedTask(10L);
        when(taggingTaskRepository.selectById(10L)).thenReturn(task);
        when(clipTagGapRepository.releaseNonInflightByTask(10L)).thenReturn(3);
        when(taggingTaskRepository.close(eq(10L), any())).thenReturn(1);

        service.close(10L);

        verify(clipTagGapRepository).releaseNonInflightByTask(10L);
        verify(clipTagGapRepository, never()).claimReleasedByLastTask(anyLong(), anyLong());
        verify(taggingTaskRepository).close(eq(10L), any());
    }

    @Test
    void close_非PAUSED_抛异常() {
        TaggerTaggingTaskDO task = new TaggerTaggingTaskDO();
        task.setId(10L);
        task.setStatus(TaggerTaskStatusEnum.RUNNING.name());
        when(taggingTaskRepository.selectById(10L)).thenReturn(task);

        assertThrows(ServiceException.class, () -> service.close(10L));
    }

    @Test
    void close_任务不存在_抛异常() {
        when(taggingTaskRepository.selectById(999L)).thenReturn(null);
        assertThrows(ServiceException.class, () -> service.close(999L));
    }

    @Test
    void close_定向移交_接收方RUNNING_正常移交() {
        TaggerTaggingTaskDO task = pausedTask(10L);
        when(taggingTaskRepository.selectById(10L)).thenReturn(task);

        TaggerTaggingTaskDO receiver = new TaggerTaggingTaskDO();
        receiver.setId(20L);
        receiver.setStatus(TaggerTaskStatusEnum.RUNNING.name());
        when(taggingTaskRepository.selectById(20L)).thenReturn(receiver);

        when(clipTagGapRepository.releaseNonInflightByTask(10L)).thenReturn(5);
        when(clipTagGapRepository.claimReleasedByLastTask(10L, 20L)).thenReturn(5);
        when(taggingTaskRepository.close(eq(10L), any())).thenReturn(1);

        service.close(10L, 20L);

        verify(clipTagGapRepository).releaseNonInflightByTask(10L);
        verify(clipTagGapRepository).claimReleasedByLastTask(10L, 20L);
        verify(taggingTaskRepository).close(eq(10L), any());
    }

    @Test
    void close_定向移交_接收方PAUSED_正常移交() {
        TaggerTaggingTaskDO task = pausedTask(10L);
        when(taggingTaskRepository.selectById(10L)).thenReturn(task);

        TaggerTaggingTaskDO receiver = new TaggerTaggingTaskDO();
        receiver.setId(20L);
        receiver.setStatus(TaggerTaskStatusEnum.PAUSED.name());
        when(taggingTaskRepository.selectById(20L)).thenReturn(receiver);

        when(clipTagGapRepository.releaseNonInflightByTask(10L)).thenReturn(3);
        when(clipTagGapRepository.claimReleasedByLastTask(10L, 20L)).thenReturn(3);
        when(taggingTaskRepository.close(eq(10L), any())).thenReturn(1);

        service.close(10L, 20L);

        verify(clipTagGapRepository).claimReleasedByLastTask(10L, 20L);
    }

    @Test
    void close_定向移交_接收方不存在_抛异常() {
        TaggerTaggingTaskDO task = pausedTask(10L);
        when(taggingTaskRepository.selectById(10L)).thenReturn(task);
        when(taggingTaskRepository.selectById(999L)).thenReturn(null);

        when(clipTagGapRepository.releaseNonInflightByTask(10L)).thenReturn(2);

        assertThrows(ServiceException.class, () -> service.close(10L, 999L));
    }

    @Test
    void close_定向移交_接收方已终结CLOSED_抛异常() {
        TaggerTaggingTaskDO task = pausedTask(10L);
        when(taggingTaskRepository.selectById(10L)).thenReturn(task);

        TaggerTaggingTaskDO receiver = new TaggerTaggingTaskDO();
        receiver.setId(20L);
        receiver.setStatus(TaggerTaskStatusEnum.CLOSED.name());
        when(taggingTaskRepository.selectById(20L)).thenReturn(receiver);

        when(clipTagGapRepository.releaseNonInflightByTask(10L)).thenReturn(2);

        assertThrows(ServiceException.class, () -> service.close(10L, 20L));
    }

    @Test
    void close_定向移交_接收方已终结COMPLETED_抛异常() {
        TaggerTaggingTaskDO task = pausedTask(10L);
        when(taggingTaskRepository.selectById(10L)).thenReturn(task);

        TaggerTaggingTaskDO receiver = new TaggerTaggingTaskDO();
        receiver.setId(20L);
        receiver.setStatus(TaggerTaskStatusEnum.COMPLETED.name());
        when(taggingTaskRepository.selectById(20L)).thenReturn(receiver);

        when(clipTagGapRepository.releaseNonInflightByTask(10L)).thenReturn(2);

        assertThrows(ServiceException.class, () -> service.close(10L, 20L));
    }

    @Test
    void close_定向移交_接收方已终结COMPLETED_WITH_ERRORS_抛异常() {
        TaggerTaggingTaskDO task = pausedTask(10L);
        when(taggingTaskRepository.selectById(10L)).thenReturn(task);

        TaggerTaggingTaskDO receiver = new TaggerTaggingTaskDO();
        receiver.setId(20L);
        receiver.setStatus(TaggerTaskStatusEnum.COMPLETED_WITH_ERRORS.name());
        when(taggingTaskRepository.selectById(20L)).thenReturn(receiver);

        when(clipTagGapRepository.releaseNonInflightByTask(10L)).thenReturn(2);

        assertThrows(ServiceException.class, () -> service.close(10L, 20L));
    }

    // ============ terminateVersionSuperseded / tryComplete 已迁移至 TaggerJobLifecycleServiceTest ============
    // 终态判定与版本落后批量终结抽出到 TaggerJobLifecycleService（独立事务 Bean），相关单测随之迁移。

    // ============ 辅助 ============

    private static TaggerTaggingTaskDO pausedTask(Long id) {
        TaggerTaggingTaskDO task = new TaggerTaggingTaskDO();
        task.setId(id);
        task.setStatus(TaggerTaskStatusEnum.PAUSED.name());
        task.setTaggerId(1L);
        task.setTargetVersion("v1.0");
        return task;
    }

    private static TaggerDO onlineTagger(Long id) {
        TaggerDO tagger = new TaggerDO();
        tagger.setId(id);
        tagger.setTaggerCode("tagger-" + id);
        tagger.setStatus(TaggerStatusEnum.ONLINE.name());
        tagger.setPipelineId("pipe-1");
        return tagger;
    }

    // ============ scanAndDispatchOnce：认领扫描排除 FAILED 行 ============

    @Test
    void scanAndDispatchOnce_认领扫描排除FAILED行() {
        TaggerTaggingTaskDO task = new TaggerTaggingTaskDO();
        task.setId(100L);
        task.setStatus(TaggerTaskStatusEnum.RUNNING.name());
        task.setTaggerId(1L);
        task.setTargetVersion("v2.0");
        task.setBatchSize(50);
        when(taggingTaskRepository.selectById(100L)).thenReturn(task);
        TaggerBackfillSegmentDO seg = segment(1L, 100L, 0L, TaggerSegmentStatusEnum.RUNNING.name());
        seg.setId(10L);
        when(backfillSegmentRepository.selectNextRunnable(100L)).thenReturn(seg);
        when(clipTagGapRepository.scanClaimableForJob(eq(1L), eq("v2.0"), eq(0L), eq(100L), eq(50)))
                .thenReturn(List.of());

        boolean processed = service.scanAndDispatchOnce(100L);

        assertFalse(processed);
        // FAILED 域由统一失败重跑承接：BACKFILL 认领扫描排除 FAILED 行（无 maxFailCount 参数）
        verify(clipTagGapRepository).scanClaimableForJob(1L, "v2.0", 0L, 100L, 50);
    }

    // ============ 统一失败重跑调度轮（RETRY 接管 FAILED 域 + 超时） ============

    @Test
    void dispatchFailedRetryForTagger_版本落后分组_批删不发起() {
        TaggerProperties.RetryScheduler cfg = new TaggerProperties.RetryScheduler();
        TaggerDO tagger = onlineTagger(1L);
        tagger.setVersionNo("v2.0");
        when(clipTagGapRepository.scanFailedGroups(3, List.of(1L), 100))
                .thenReturn(List.of(failedGroup(1L, "v1.0", 10, 0, 0)));
        when(clipTagGapRepository.batchDeleteStrandedFailed(1L, "v1.0", 1000)).thenReturn(10);
        when(clipTagGapRepository.scanFailedForRetry(eq(1L), eq("v2.0"), anyInt(), anyInt())).thenReturn(List.of());

        service.dispatchFailedRetryForTagger(tagger, cfg);

        verify(clipTagGapRepository).batchDeleteStrandedFailed(1L, "v1.0", 1000);
        verify(clipTagGapRepository, never()).batchReleaseStrandedFailed(anyLong(), anyString(), anyInt());
        verify(taggingTaskRepository, never()).insertJobTask(any());
    }

    @Test
    void dispatchFailedRetryForTagger_数值相等字符串不同_批删() {
        TaggerProperties.RetryScheduler cfg = new TaggerProperties.RetryScheduler();
        TaggerDO tagger = onlineTagger(1L);
        tagger.setVersionNo("v1.0");
        when(clipTagGapRepository.scanFailedGroups(3, List.of(1L), 100))
                .thenReturn(List.of(failedGroup(1L, "1.0", 3, 0, 0)));
        when(clipTagGapRepository.batchDeleteStrandedFailed(1L, "1.0", 1000)).thenReturn(3);
        when(clipTagGapRepository.scanFailedForRetry(eq(1L), eq("v1.0"), anyInt(), anyInt())).thenReturn(List.of());

        service.dispatchFailedRetryForTagger(tagger, cfg);

        // 数值相等但字符串不同（1.0 / v1.0）：认领谓词要求字符串精确相等，永不可被作业承接 → 批删
        verify(clipTagGapRepository).batchDeleteStrandedFailed(1L, "1.0", 1000);
        verify(clipTagGapRepository, never()).batchReleaseStrandedFailed(anyLong(), anyString(), anyInt());
        verify(taggingTaskRepository, never()).insertJobTask(any());
    }

    @Test
    void dispatchFailedRetryForTagger_版本高于ACTIVE_跳过删与释放() {
        TaggerProperties.RetryScheduler cfg = new TaggerProperties.RetryScheduler();
        TaggerDO tagger = onlineTagger(1L);
        tagger.setVersionNo("v1.0");
        when(clipTagGapRepository.scanFailedGroups(3, List.of(1L), 100))
                .thenReturn(List.of(failedGroup(1L, "v2.0", 5, 2, 5)));
        when(clipTagGapRepository.scanFailedForRetry(eq(1L), eq("v1.0"), anyInt(), anyInt())).thenReturn(List.of());

        service.dispatchFailedRetryForTagger(tagger, cfg);

        // 版本高于 ACTIVE（异常数据）：warn 跳过，不删不释放不发起
        verify(clipTagGapRepository, never()).batchDeleteStrandedFailed(anyLong(), anyString(), anyInt());
        verify(clipTagGapRepository, never()).batchReleaseStrandedFailed(anyLong(), anyString(), anyInt());
        verify(taggingTaskRepository, never()).insertJobTask(any());
    }

    @Test
    void dispatchFailedRetryForTagger_滞留释放后可扫() {
        TaggerProperties.RetryScheduler cfg = new TaggerProperties.RetryScheduler();
        TaggerDO tagger = onlineTagger(1L);
        tagger.setVersionNo("v2.0");
        when(taggerRepository.selectById(1L)).thenReturn(tagger);
        when(clipTagGapRepository.scanFailedGroups(3, List.of(1L), 100))
                .thenReturn(List.of(failedGroup(1L, "v2.0", 5, 5, 5)));
        when(clipTagGapRepository.batchReleaseStrandedFailed(1L, "v2.0", 1000)).thenReturn(5);
        when(clipTagGapRepository.scanFailedForRetry(1L, "v2.0", 3, 50))
                .thenReturn(List.of(failedGap(11L, "v2.0")));
        when(clipTagGapRepository.claimStrandedById(11L, 100L)).thenReturn(1);
        when(dispatchService.dispatchJobPage(any(), any(), eq(1)))
                .thenReturn(TaggerDispatchService.JobDispatchOutcome.DISPATCHED);

        service.dispatchFailedRetryForTagger(tagger, cfg);

        verify(clipTagGapRepository).batchReleaseStrandedFailed(1L, "v2.0", 1000);
        ArgumentCaptor<TaggerTaggingTaskDO> captor = ArgumentCaptor.forClass(TaggerTaggingTaskDO.class);
        verify(taggingTaskRepository).insertJobTask(captor.capture());
        assertEquals("RETRY", captor.getValue().getTaskType());
        assertEquals("SCHEDULED", captor.getValue().getTriggerMode());
        assertEquals("system-retry", captor.getValue().getCreatedBy());
        verify(clipTagGapRepository).claimStrandedById(11L, 100L);
    }

    @Test
    void dispatchFailedRetryForTagger_超限组仅日志不发起() {
        TaggerProperties.RetryScheduler cfg = new TaggerProperties.RetryScheduler();
        TaggerDO tagger = onlineTagger(1L);
        tagger.setVersionNo("v2.0");
        when(clipTagGapRepository.scanFailedGroups(3, List.of(1L), 100))
                .thenReturn(List.of(failedGroup(1L, "v2.0", 7, 0, 0)));
        when(clipTagGapRepository.scanFailedForRetry(eq(1L), eq("v2.0"), anyInt(), anyInt())).thenReturn(List.of());

        service.dispatchFailedRetryForTagger(tagger, cfg);

        // 全部超限：仅 warn 滞留日志，不删不释放不发起（扫描谓词 fail_count < 上限天然排除超限行）
        verify(clipTagGapRepository, never()).batchDeleteStrandedFailed(anyLong(), anyString(), anyInt());
        verify(clipTagGapRepository, never()).batchReleaseStrandedFailed(anyLong(), anyString(), anyInt());
        verify(taggingTaskRepository, never()).insertJobTask(any());
    }

    @Test
    void dispatchFailedRetryOnce_单tagger失败不阻断() {
        TaggerDO t1 = onlineTagger(1L);
        t1.setVersionNo("v1.0");
        TaggerDO t2 = onlineTagger(2L);
        t2.setVersionNo("v1.0");
        when(taggerRepository.selectByStatus("ONLINE")).thenReturn(List.of(t1, t2));
        when(clipTagGapRepository.scanFailedGroups(anyInt(), eq(List.of(1L)), anyInt()))
                .thenThrow(new RuntimeException("boom"));
        when(clipTagGapRepository.scanFailedGroups(anyInt(), eq(List.of(2L)), anyInt())).thenReturn(List.of());
        when(clipTagGapRepository.scanFailedForRetry(eq(2L), eq("v1.0"), anyInt(), anyInt())).thenReturn(List.of());

        assertDoesNotThrow(() -> service.dispatchFailedRetryOnce());

        verify(clipTagGapRepository).scanFailedForRetry(eq(2L), eq("v1.0"), anyInt(), anyInt());
    }

    @Test
    void createRetryTaskForTagger_扫描谓词透传() {
        TaggerDO tagger = onlineTagger(1L);
        tagger.setVersionNo("v2.0");
        when(taggerRepository.selectById(1L)).thenReturn(tagger);
        when(clipTagGapRepository.scanFailedForRetry(1L, "v2.0", 3, 50))
                .thenReturn(List.of(failedGap(11L, "v2.0")));
        when(clipTagGapRepository.claimStrandedById(11L, 100L)).thenReturn(1);
        when(dispatchService.dispatchJobPage(any(), any(), eq(1)))
                .thenReturn(TaggerDispatchService.JobDispatchOutcome.DISPATCHED);

        // 谓词透传：maxFailCount 取 RetryScheduler.maxRetriesPerEntity（默认 3），limit 取
        // maxFailedPerTaggerPerCycle（默认 50）——超限行由扫描谓词排除、超页行留待下轮
        service.createRetryTaskForTagger(1L, "v2.0", 50, 3);

        verify(clipTagGapRepository).scanFailedForRetry(1L, "v2.0", 3, 50);
        verify(taggingTaskRepository).insertJobTask(any());
        verify(clipTagGapRepository).claimStrandedById(11L, 100L);
        verify(taggingTaskRepository, never()).finish(anyLong(), any(), any());
    }

    @Test
    void createAndDispatchRetryTask_空认领_任务直接COMPLETED() {
        TaggerDO tagger = onlineTagger(1L);
        tagger.setVersionNo("v2.0");
        when(taggerRepository.selectById(1L)).thenReturn(tagger);
        when(clipTagGapRepository.claimStrandedById(11L, 100L)).thenReturn(0);

        Long taskId = service.createAndDispatchRetryTask(1L, List.of(failedGap(11L, "v2.0")), "MANUAL", "op");

        assertEquals(100L, taskId);
        verify(taggingTaskRepository).finish(100L, TaggerTaskStatusEnum.RUNNING.name(),
                TaggerTaskStatusEnum.COMPLETED.name());
        verify(dispatchService, never()).dispatchJobPage(any(), any(), anyInt());
        verify(jobLifecycleService, never()).tryComplete(any());
    }

    @Test
    void createAndDispatchRetryTask_未真正发起_tryComplete收敛() {
        TaggerDO tagger = onlineTagger(1L);
        tagger.setVersionNo("v2.0");
        when(taggerRepository.selectById(1L)).thenReturn(tagger);
        when(clipTagGapRepository.claimStrandedById(11L, 100L)).thenReturn(1);
        when(dispatchService.dispatchJobPage(any(), any(), eq(1)))
                .thenReturn(TaggerDispatchService.JobDispatchOutcome.CONFIG_REJECTED);

        service.createAndDispatchRetryTask(1L, List.of(failedGap(11L, "v2.0")), "MANUAL", "op");

        verify(jobLifecycleService).tryComplete(any(TaggerTaggingTaskDO.class));
        verify(taggingTaskRepository, never()).finish(anyLong(), any(), any());
    }

    @Test
    void createAndDispatchManualRetryTask_跨tagger单任务_认领发起() {
        when(clipTagGapRepository.claimStrandedById(11L, 100L)).thenReturn(1);
        when(clipTagGapRepository.claimStrandedById(12L, 100L)).thenReturn(1);
        when(dispatchService.dispatchManualRetryTask(any(), any()))
                .thenReturn(TaggerDispatchService.JobDispatchOutcome.DISPATCHED);

        Long taskId = service.createAndDispatchManualRetryTask(
                List.of(failedGap(11L, "v1.0"), failedGap(12L, "v2.0")), "op");

        assertEquals(100L, taskId);
        // 跨 tagger 单任务：RETRY + MANUAL 行型，tagger_id / target_version 均 NULL（类似 REALTIME 实例行形态）
        ArgumentCaptor<TaggerTaggingTaskDO> captor = ArgumentCaptor.forClass(TaggerTaggingTaskDO.class);
        verify(taggingTaskRepository).insertJobTask(captor.capture());
        assertEquals("RETRY", captor.getValue().getTaskType());
        assertEquals("MANUAL", captor.getValue().getTriggerMode());
        assertNull(captor.getValue().getTaggerId());
        assertNull(captor.getValue().getTargetVersion());
        verify(dispatchService).dispatchManualRetryTask(any(), any());
        verify(jobLifecycleService, never()).tryComplete(any());
    }

    @Test
    void createAndDispatchManualRetryTask_空认领_任务直接COMPLETED() {
        when(clipTagGapRepository.claimStrandedById(11L, 100L)).thenReturn(0);

        Long taskId = service.createAndDispatchManualRetryTask(List.of(failedGap(11L, "v1.0")), "op");

        assertEquals(100L, taskId);
        verify(taggingTaskRepository).finish(100L, TaggerTaskStatusEnum.RUNNING.name(),
                TaggerTaskStatusEnum.COMPLETED.name());
        verify(dispatchService, never()).dispatchManualRetryTask(any(), any());
        verify(jobLifecycleService, never()).tryComplete(any());
    }

    @Test
    void createAndDispatchManualRetryTask_未真正发起_tryComplete收敛() {
        when(clipTagGapRepository.claimStrandedById(11L, 100L)).thenReturn(1);
        when(dispatchService.dispatchManualRetryTask(any(), any()))
                .thenReturn(TaggerDispatchService.JobDispatchOutcome.CONFIG_REJECTED);

        service.createAndDispatchManualRetryTask(List.of(failedGap(11L, "v1.0")), "op");

        verify(jobLifecycleService).tryComplete(any(TaggerTaggingTaskDO.class));
        verify(taggingTaskRepository, never()).finish(anyLong(), any(), any());
    }

    // ============ 辅助 ============

    private static TaggerBackfillSegmentDO segment(Long from, Long to, Long cursor, String status) {
        TaggerBackfillSegmentDO seg = new TaggerBackfillSegmentDO();
        seg.setSeqFrom(from);
        seg.setSeqTo(to);
        seg.setCursor(cursor);
        seg.setStatus(status);
        return seg;
    }

    private static TaggerFailedGapGroupBO failedGroup(Long taggerId, String targetVersion,
                                                      long failedCount, long heldCount, long eligibleCount) {
        TaggerFailedGapGroupBO group = new TaggerFailedGapGroupBO();
        group.setTaggerId(taggerId);
        group.setTargetVersion(targetVersion);
        group.setFailedCount(failedCount);
        group.setHeldCount(heldCount);
        group.setEligibleCount(eligibleCount);
        return group;
    }

    private static TaggerClipTagGapDO failedGap(Long id, String targetVersion) {
        TaggerClipTagGapDO gap = new TaggerClipTagGapDO();
        gap.setId(id);
        gap.setClipNo("clip-" + id);
        gap.setTaggerId(1L);
        gap.setGapType("FAILED");
        gap.setTargetVersion(targetVersion);
        return gap;
    }
}

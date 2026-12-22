package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.controller.vo.tagger.TaggerErrorCodes;
import com.deepway.adc.datamini.dal.dataobject.ClipDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerTaggingTaskDO;
import com.deepway.adc.datamini.enums.ProcessStatusEnum;
import com.deepway.adc.datamini.repository.ClipRepository;
import com.deepway.adc.datamini.repository.TaggerClipTagGapRepository;
import com.deepway.adc.datamini.repository.TaggerTaggingTaskRepository;
import com.deepway.adc.datamini.service.dto.tagger.RequirementMatchItem;
import com.deepway.adc.datamini.service.support.TaggerAccumulateWindowLock;
import com.deepway.adc.framework.common.exception.ServiceException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;
import org.redisson.api.RLock;
import org.redisson.api.RedissonClient;

import java.time.Instant;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * 实时缺口服务编排单元测试（§5.3：缺口写入 → 窗口锁内认领 → 攒满 N 触发发起）
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class RealtimeGapServiceTest {

    private static final String CLIP_NO = "c-001";
    private static final Long TASK_ID = 95L;

    @Mock
    private ClipRepository clipRepository;
    @Mock
    private TaggerClipTagGapRepository clipTagGapRepository;
    @Mock
    private TaggerTaggingTaskRepository taggingTaskRepository;
    @Mock
    private TaggerGapLedgerService gapLedgerService;
    @Mock
    private TaggerDispatchService taggerDispatchService;
    @Mock
    private RedissonClient redissonClient;
    @Mock
    private RLock windowLock;

    private RealtimeGapService realtimeGapService;

    @BeforeEach
    void setUp() throws Exception {
        when(redissonClient.getLock(eq(TaggerAccumulateWindowLock.LOCK_KEY))).thenReturn(windowLock);
        when(windowLock.tryLock(anyLong(), anyLong(), any())).thenReturn(true);
        // 持锁判定打桩：mock 默认 false 会导致 finally 跳过 unlock
        when(windowLock.isHeldByCurrentThread()).thenReturn(true);
        realtimeGapService = new RealtimeGapService(clipRepository, clipTagGapRepository, taggingTaskRepository,
                gapLedgerService, new TaggerAccumulateWindowLock(redissonClient), taggerDispatchService);
    }

    private static ClipDO clip() {
        ClipDO clip = new ClipDO();
        clip.setClipNo(CLIP_NO);
        clip.setSourceType("TEST");
        clip.setProcessStatus(ProcessStatusEnum.STANDARDIZED.name());
        clip.setCreateTime(Instant.parse("2026-09-01T00:00:00Z"));
        return clip;
    }

    @Test
    void clip不存在_抛CLIP_NOT_FOUND由调用方决定重试() {
        when(clipRepository.selectClipByClipNo(CLIP_NO)).thenReturn(null);

        ServiceException e = assertThrows(ServiceException.class,
                () -> realtimeGapService.onClipCreated(CLIP_NO));

        assertEquals(TaggerErrorCodes.CLIP_NOT_FOUND, e.getCode());
        verifyNoInteractions(gapLedgerService, taggerDispatchService);
    }

    @Test
    void 无缺口产生_不进入认领与发起() {
        when(clipRepository.selectClipByClipNo(CLIP_NO)).thenReturn(clip());
        when(gapLedgerService.recordGaps(any(ClipDO.class), any())).thenReturn(List.of());

        realtimeGapService.onClipCreated(CLIP_NO);

        verify(gapLedgerService, never()).claimIntoOpenTask(any(), anyList());
        verifyNoInteractions(taggerDispatchService);
    }

    @Test
    void 认领在窗口锁内执行_攒满N_触发发起() {
        when(clipRepository.selectClipByClipNo(CLIP_NO)).thenReturn(clip());
        List<RequirementMatchItem> pending = List.of(
                new RequirementMatchItem(7L, "tagger-7", "标签7", "v1.2.0"));
        when(gapLedgerService.recordGaps(any(ClipDO.class), any())).thenReturn(pending);
        when(gapLedgerService.claimIntoOpenTask(eq(CLIP_NO), eq(pending))).thenReturn(TASK_ID);
        when(clipTagGapRepository.countByTaskId(TASK_ID)).thenReturn(50L);
        TaggerTaggingTaskDO task = new TaggerTaggingTaskDO();
        task.setId(TASK_ID);
        task.setBatchSize(50);
        when(taggingTaskRepository.selectById(TASK_ID)).thenReturn(task);

        realtimeGapService.onClipCreated(CLIP_NO);

        // 认领段必须经窗口锁执行（与关窗发起互斥，§5.3）
        verify(gapLedgerService).claimIntoOpenTask(eq(CLIP_NO), eq(pending));
        verify(windowLock).unlock();
        verify(taggerDispatchService).dispatchInstance(TASK_ID);
    }

    @Test
    void 认领后未攒满N_不触发发起() {
        when(clipRepository.selectClipByClipNo(CLIP_NO)).thenReturn(clip());
        List<RequirementMatchItem> pending = List.of(
                new RequirementMatchItem(7L, "tagger-7", "标签7", "v1.2.0"));
        when(gapLedgerService.recordGaps(any(ClipDO.class), any())).thenReturn(pending);
        when(gapLedgerService.claimIntoOpenTask(eq(CLIP_NO), eq(pending))).thenReturn(TASK_ID);
        when(clipTagGapRepository.countByTaskId(TASK_ID)).thenReturn(3L);
        TaggerTaggingTaskDO task = new TaggerTaggingTaskDO();
        task.setId(TASK_ID);
        task.setBatchSize(50);
        when(taggingTaskRepository.selectById(TASK_ID)).thenReturn(task);

        realtimeGapService.onClipCreated(CLIP_NO);

        verify(taggerDispatchService, never()).dispatchInstance(anyLong());
    }
}

package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.config.TaggerProperties;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerErrorCodes;
import com.deepway.adc.datamini.dal.dataobject.TaggerPendingEventDO;
import com.deepway.adc.datamini.repository.TaggerPendingEventRepository;
import com.deepway.adc.framework.common.exception.ServiceException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.time.LocalDateTime;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 待处理事件重处理单元测试（P0-04 / P0-06）：
 * 租约认领、回调/落库依赖满足即完成、未满足按等待窗口重试或超窗口隔离、未知类型隔离、授权重放。
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class TaggerPendingEventServiceTest {

    @Mock
    private TaggerPendingEventRepository pendingEventRepository;
    @Mock
    private PipelineCallbackService pipelineCallbackService;
    @Mock
    private RealtimeGapService realtimeGapService;

    private TaggerProperties taggerProperties;
    private TaggerPendingEventService service;

    @BeforeEach
    void setUp() {
        taggerProperties = new TaggerProperties();
        service = new TaggerPendingEventService(pendingEventRepository, pipelineCallbackService,
                realtimeGapService, taggerProperties);
    }

    private TaggerPendingEventDO event(String type, String payload, LocalDateTime firstReceivedAt) {
        TaggerPendingEventDO e = new TaggerPendingEventDO();
        e.setId(1L);
        e.setEventType(type);
        e.setPayload(payload);
        e.setFirstReceivedAt(firstReceivedAt);
        return e;
    }

    private void stubReadyClaimable(TaggerPendingEventDO e) {
        when(pendingEventRepository.selectReady(anyInt())).thenReturn(List.of(e));
        when(pendingEventRepository.claim(eq(1L), anyInt())).thenReturn(1);
    }

    @Test
    void 认领失败_跳过重处理() {
        TaggerPendingEventDO e = event(TaggerPendingEventService.PIPELINE_CALLBACK, "{}", LocalDateTime.now());
        when(pendingEventRepository.selectReady(anyInt())).thenReturn(List.of(e));
        when(pendingEventRepository.claim(eq(1L), anyInt())).thenReturn(0);

        service.replayReadyEvents();

        verify(pipelineCallbackService, never()).handleCallback(any());
        verify(pendingEventRepository, never()).markDone(anyLong());
    }

    @Test
    void 回调可关联_标记完成() {
        TaggerPendingEventDO e = event(TaggerPendingEventService.PIPELINE_CALLBACK,
                "{\"pipeline_id\":\"p1\",\"instance_code\":\"run1\"}", LocalDateTime.now());
        stubReadyClaimable(e);
        when(pipelineCallbackService.handleCallback(any())).thenReturn(true);

        service.replayReadyEvents();

        verify(pendingEventRepository).markDone(1L);
        verify(pendingEventRepository, never()).release(anyLong(), anyString(), anyInt());
    }

    @Test
    void 回调仍无run_ref_未超窗口_释放重试() {
        TaggerPendingEventDO e = event(TaggerPendingEventService.PIPELINE_CALLBACK,
                "{\"pipeline_id\":\"p1\"}", LocalDateTime.now());
        stubReadyClaimable(e);
        when(pipelineCallbackService.handleCallback(any())).thenReturn(false);

        service.replayReadyEvents();

        verify(pendingEventRepository).release(eq(1L), anyString(), anyInt());
        verify(pendingEventRepository, never()).quarantine(anyLong(), anyString());
        // 未超等待窗口不转手动入账（覆盖乱序等待 run_ref 落库）
        verify(pipelineCallbackService, never()).settleManualResult(any());
    }

    @Test
    void 回调仍无run_ref_超等待窗口_手动入账成功_标记完成() {
        LocalDateTime old = LocalDateTime.now()
                .minusSeconds(taggerProperties.getPendingEvent().getWaitWindowSeconds() + 100);
        TaggerPendingEventDO e = event(TaggerPendingEventService.PIPELINE_CALLBACK, "{\"pipeline_id\":\"p1\"}", old);
        stubReadyClaimable(e);
        when(pipelineCallbackService.handleCallback(any())).thenReturn(false);
        when(pipelineCallbackService.settleManualResult(any())).thenReturn(true);

        service.replayReadyEvents();

        verify(pipelineCallbackService).settleManualResult(any());
        verify(pendingEventRepository).markDone(1L);
        verify(pendingEventRepository, never()).quarantine(anyLong(), anyString());
        verify(pendingEventRepository, never()).release(anyLong(), anyString(), anyInt());
    }

    @Test
    void 回调仍无run_ref_超等待窗口_手动入账tagger未登记_隔离() {
        LocalDateTime old = LocalDateTime.now()
                .minusSeconds(taggerProperties.getPendingEvent().getWaitWindowSeconds() + 100);
        TaggerPendingEventDO e = event(TaggerPendingEventService.PIPELINE_CALLBACK, "{\"pipeline_id\":\"p1\"}", old);
        stubReadyClaimable(e);
        when(pipelineCallbackService.handleCallback(any())).thenReturn(false);
        when(pipelineCallbackService.settleManualResult(any())).thenReturn(false);

        service.replayReadyEvents();

        verify(pendingEventRepository).quarantine(eq(1L), anyString());
        verify(pendingEventRepository, never()).markDone(anyLong());
        verify(pendingEventRepository, never()).release(anyLong(), anyString(), anyInt());
    }

    @Test
    void clip已可见_标记完成() {
        TaggerPendingEventDO e = event(TaggerPendingEventService.CLIP_CREATED,
                "{\"outputs\":{\"clip_no\":\"c1\"}}", LocalDateTime.now());
        stubReadyClaimable(e);

        service.replayReadyEvents();

        verify(realtimeGapService).onClipCreated("c1");
        verify(pendingEventRepository).markDone(1L);
    }

    @Test
    void clip仍未落库_未超窗口_释放重试() {
        TaggerPendingEventDO e = event(TaggerPendingEventService.CLIP_CREATED,
                "{\"outputs\":{\"clip_no\":\"c1\"}}", LocalDateTime.now());
        stubReadyClaimable(e);
        doThrowClipNotFound();

        service.replayReadyEvents();

        verify(pendingEventRepository).release(eq(1L), anyString(), anyInt());
        verify(pendingEventRepository, never()).quarantine(anyLong(), anyString());
    }

    @Test
    void clip仍未落库_超等待窗口_隔离() {
        LocalDateTime old = LocalDateTime.now()
                .minusSeconds(taggerProperties.getPendingEvent().getWaitWindowSeconds() + 100);
        TaggerPendingEventDO e = event(TaggerPendingEventService.CLIP_CREATED,
                "{\"outputs\":{\"clip_no\":\"c1\"}}", old);
        stubReadyClaimable(e);
        doThrowClipNotFound();

        service.replayReadyEvents();

        verify(pendingEventRepository).quarantine(eq(1L), anyString());
    }

    @Test
    void 非clip缺失的业务异常_释放而非隔离() {
        TaggerPendingEventDO e = event(TaggerPendingEventService.CLIP_CREATED,
                "{\"outputs\":{\"clip_no\":\"c1\"}}", LocalDateTime.now());
        stubReadyClaimable(e);
        doThrow(new ServiceException(TaggerErrorCodes.PARAM_INVALID, "boom"))
                .when(realtimeGapService).onClipCreated(anyString());

        service.replayReadyEvents();

        // 非 CLIP_NOT_FOUND 的异常沿 catch 释放重试，不静默丢弃、不隔离
        verify(pendingEventRepository).release(eq(1L), anyString(), anyInt());
        verify(pendingEventRepository, never()).quarantine(anyLong(), anyString());
    }

    @Test
    void 未知事件类型_直接隔离() {
        TaggerPendingEventDO e = event("UNKNOWN", "{}", LocalDateTime.now());
        stubReadyClaimable(e);

        service.replayReadyEvents();

        verify(pendingEventRepository).quarantine(eq(1L), anyString());
    }

    @Test
    void 授权重放_回调事件_不刷新等待窗口() {
        TaggerPendingEventDO e = event(TaggerPendingEventService.PIPELINE_CALLBACK, "{}", LocalDateTime.now());
        when(pendingEventRepository.selectById(1L)).thenReturn(e);
        when(pendingEventRepository.replay(1L, false)).thenReturn(1);

        assertTrue(service.replayQuarantined(1L));

        // 人工授权即视为确认手动发起：不刷新窗口起点，下次调度直接过期转手动入账
        verify(pendingEventRepository).replay(1L, false);
    }

    @Test
    void 授权重放_非回调类型_刷新等待窗口() {
        TaggerPendingEventDO e = event(TaggerPendingEventService.CLIP_CREATED, "{}", LocalDateTime.now());
        when(pendingEventRepository.selectById(2L)).thenReturn(e);
        when(pendingEventRepository.replay(2L, true)).thenReturn(1);

        assertTrue(service.replayQuarantined(2L));

        verify(pendingEventRepository).replay(2L, true);
    }

    @Test
    void 授权重放_重放未命中返回false() {
        TaggerPendingEventDO e = event(TaggerPendingEventService.PIPELINE_CALLBACK, "{}", LocalDateTime.now());
        when(pendingEventRepository.selectById(3L)).thenReturn(e);
        when(pendingEventRepository.replay(3L, false)).thenReturn(0);

        assertFalse(service.replayQuarantined(3L));
    }

    @Test
    void 授权重放_事件不存在返回false() {
        when(pendingEventRepository.selectById(9L)).thenReturn(null);

        assertFalse(service.replayQuarantined(9L));
        verify(pendingEventRepository, never()).replay(anyLong(), anyBoolean());
    }

    @Test
    void 查询隔离事件_透传mapper结果() {
        List<TaggerPendingEventDO> expected = List.of(new TaggerPendingEventDO());
        when(pendingEventRepository.selectQuarantined(50)).thenReturn(expected);
        assertSame(expected, service.listQuarantined(50));
    }

    private void doThrowClipNotFound() {
        doThrow(new ServiceException(TaggerErrorCodes.CLIP_NOT_FOUND, "clip 不存在"))
                .when(realtimeGapService).onClipCreated(anyString());
    }
}

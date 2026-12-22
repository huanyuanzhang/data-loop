package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagGapDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagHistoryDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerClipTagStatusDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerPipelineRunRefDO;
import com.deepway.adc.datamini.mq.message.PipelineCallbackMessage;
import com.deepway.adc.datamini.repository.TaggerClipTagGapRepository;
import com.deepway.adc.datamini.repository.TaggerClipTagHistoryRepository;
import com.deepway.adc.datamini.repository.TaggerClipTagStatusRepository;
import com.deepway.adc.datamini.repository.TaggerDispatchBatchRepository;
import com.deepway.adc.datamini.repository.TaggerPipelineRunRefRepository;
import com.deepway.adc.datamini.repository.TaggerRepository;
import com.deepway.adc.datamini.repository.TaggerTaggingTaskRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 手动发起的打标回调入账单元测试（设计文档：手动回调入账方案）：
 * 规则 1（同版本在途冲突丢弃）/ 规则 2（版本无信息增益丢弃）/ 规则 3（接受入账），
 * 失败结果不入账、ALREADY_TAGGED / EMPTY_SESSION 视同成功、缺口消解仅 CLOSE、
 * tagger_code 未登记整条留人工、幂等查重、版本全缺失跳过、history 落值（BACKFILL/MANUAL）。
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class PipelineCallbackServiceManualSettleTest {

    private static final String RUN_ID = "run-manual-1";
    private static final String PIPELINE_ID = "p1";
    private static final String CLIP_NO = "clip-1";
    private static final String TAGGER_CODE = "weather";
    private static final Long TAGGER_ID = 100L;
    private static final String VERSION = "v1.2";

    @Mock
    private TaggerPipelineRunRefRepository pipelineRunRefRepository;
    @Mock
    private TaggerRepository taggerRepository;
    @Mock
    private TaggerClipTagHistoryRepository clipTagHistoryRepository;
    @Mock
    private TaggerClipTagStatusRepository clipTagStatusRepository;
    @Mock
    private TaggerClipTagGapRepository clipTagGapRepository;
    @Mock
    private TaggerDispatchBatchRepository dispatchBatchRepository;
    @Mock
    private TaggerTaggingTaskRepository taggingTaskRepository;
    @Mock
    private TaggerJobLifecycleService jobLifecycleService;

    private PipelineCallbackService service;

    @BeforeEach
    void setUp() {
        service = new PipelineCallbackService(pipelineRunRefRepository, taggerRepository, clipTagHistoryRepository,
                clipTagStatusRepository, clipTagGapRepository, dispatchBatchRepository, taggingTaskRepository,
                jobLifecycleService);
        when(taggerRepository.selectByCode(TAGGER_CODE)).thenReturn(tagger());
        when(clipTagHistoryRepository.countByIdempotency(anyString(), anyString(), anyLong())).thenReturn(0L);
        when(clipTagGapRepository.selectByClipNoAndTaggerId(anyString(), anyLong())).thenReturn(List.of());
    }

    private TaggerDO tagger() {
        TaggerDO tagger = new TaggerDO();
        tagger.setId(TAGGER_ID);
        tagger.setTaggerCode(TAGGER_CODE);
        tagger.setPipelineId(PIPELINE_ID);
        return tagger;
    }

    private PipelineCallbackMessage msg(String status, String error, String actualVersion, String declaredVersion) {
        PipelineCallbackMessage msg = new PipelineCallbackMessage();
        msg.setPipelineId(PIPELINE_ID);
        msg.setInstanceCode(RUN_ID);
        msg.setStartedAtMs(1750000000000L);
        msg.setFinishedAtMs(1750000060000L);
        PipelineCallbackMessage.Outputs outputs = new PipelineCallbackMessage.Outputs();
        outputs.setClipNo(CLIP_NO);
        PipelineCallbackMessage.TaggerResult result = new PipelineCallbackMessage.TaggerResult();
        result.setTagger(TAGGER_CODE);
        result.setStatus(status);
        result.setError(error);
        result.setClipNo(CLIP_NO);
        result.setTaggerVersion(actualVersion);
        outputs.setResults(List.of(result));
        msg.setOutputs(outputs);
        PipelineCallbackMessage.Inputs inputs = new PipelineCallbackMessage.Inputs();
        inputs.setClipNo(CLIP_NO);
        PipelineCallbackMessage.TaggerInput taggerInput = new PipelineCallbackMessage.TaggerInput();
        taggerInput.setTaggerKey(TAGGER_CODE);
        taggerInput.setVersion(declaredVersion);
        inputs.setTaggers(List.of(taggerInput));
        msg.setInputs(inputs);
        return msg;
    }

    private TaggerClipTagStatusDO currentStatus(String achievedVersion, String attemptVersion, String attemptStatus) {
        TaggerClipTagStatusDO current = new TaggerClipTagStatusDO();
        current.setClipNo(CLIP_NO);
        current.setTaggerId(TAGGER_ID);
        current.setAchievedVersion(achievedVersion);
        current.setAttemptVersion(attemptVersion);
        current.setAttemptStatus(attemptStatus);
        return current;
    }

    private TaggerClipTagGapDO gap(Long id, String targetVersion) {
        TaggerClipTagGapDO gap = new TaggerClipTagGapDO();
        gap.setId(id);
        gap.setClipNo(CLIP_NO);
        gap.setTaggerId(TAGGER_ID);
        gap.setTargetVersion(targetVersion);
        return gap;
    }

    // ---------------- 规则判定 ----------------

    @Test
    void 规则1_同版本在途冲突_丢弃() {
        when(clipTagStatusRepository.selectByClipNoAndTaggerIdForUpdate(CLIP_NO, TAGGER_ID))
                .thenReturn(currentStatus(null, VERSION, "DISPATCHED"));

        assertTrue(service.settleManualResult(msg("SUCCEEDED", null, VERSION, VERSION)));

        verify(clipTagHistoryRepository, never()).insert(any());
        verify(clipTagStatusRepository, never()).insert(any());
        verify(clipTagStatusRepository, never()).updateConverged(any());
        verify(clipTagStatusRepository, never()).advanceAchieved(anyString(), anyLong(), anyString(), any(), anyLong());
    }

    @Test
    void 规则2_版本不高于达成版本_丢弃() {
        when(clipTagStatusRepository.selectByClipNoAndTaggerIdForUpdate(CLIP_NO, TAGGER_ID))
                .thenReturn(currentStatus("v1.5", "v1.0", "FAILED"));

        assertTrue(service.settleManualResult(msg("SUCCEEDED", null, VERSION, VERSION)));

        verify(clipTagHistoryRepository, never()).insert(any());
        verify(clipTagStatusRepository, never()).advanceAchieved(anyString(), anyLong(), anyString(), any(), anyLong());
    }

    @Test
    void 规则3_无记录_接受_AB两组一次写齐() {
        when(clipTagStatusRepository.selectByClipNoAndTaggerIdForUpdate(CLIP_NO, TAGGER_ID)).thenReturn(null);

        assertTrue(service.settleManualResult(msg("SUCCEEDED", null, VERSION, VERSION)));

        verify(clipTagHistoryRepository).insert(any());
        ArgumentCaptor<TaggerClipTagStatusDO> captor = ArgumentCaptor.forClass(TaggerClipTagStatusDO.class);
        verify(clipTagStatusRepository).insert(captor.capture());
        TaggerClipTagStatusDO inserted = captor.getValue();
        assertEquals(VERSION, inserted.getAchievedVersion());
        assertEquals(VERSION, inserted.getAttemptVersion());
        assertEquals("SUCCESS", inserted.getAttemptStatus());
        assertEquals(RUN_ID, inserted.getAttemptRunId());
        assertEquals(0, inserted.getFailCount());
        assertNull(inserted.getAttemptErrorCode());
    }

    @Test
    void 规则3_有记录_接受_达成推进且尝试收敛() {
        when(clipTagStatusRepository.selectByClipNoAndTaggerIdForUpdate(CLIP_NO, TAGGER_ID))
                .thenReturn(currentStatus("v1.1", "v1.0", "FAILED"));

        assertTrue(service.settleManualResult(msg("SUCCEEDED", null, VERSION, VERSION)));

        verify(clipTagStatusRepository).advanceAchieved(eq(CLIP_NO), eq(TAGGER_ID), eq(VERSION), any(), any());
        ArgumentCaptor<TaggerClipTagStatusDO> captor = ArgumentCaptor.forClass(TaggerClipTagStatusDO.class);
        verify(clipTagStatusRepository).updateConverged(captor.capture());
        assertEquals(VERSION, captor.getValue().getAttemptVersion());
        assertEquals(RUN_ID, captor.getValue().getAttemptRunId());
        assertEquals(0, captor.getValue().getFailCount());
    }

    @Test
    void 缺口消解_达标删行_未达标保持不标失败() {
        when(clipTagStatusRepository.selectByClipNoAndTaggerIdForUpdate(CLIP_NO, TAGGER_ID))
                .thenReturn(currentStatus("v1.1", "v1.0", "FAILED"));
        when(clipTagGapRepository.selectByClipNoAndTaggerId(CLIP_NO, TAGGER_ID))
                .thenReturn(List.of(gap(1L, "v1.2"), gap(2L, "v2.0")));

        assertTrue(service.settleManualResult(msg("SUCCEEDED", null, VERSION, VERSION)));

        verify(clipTagGapRepository).deleteById(1L);
        verify(clipTagGapRepository, never()).deleteById(2L);
        // manual 变体显式绕开 MARK_FAILED：未达标缺口保持原状
        verify(clipTagGapRepository, never()).markFailedById(anyLong());
    }

    // ---------------- 结果筛选 ----------------

    @Test
    void 失败结果不入账() {
        when(clipTagStatusRepository.selectByClipNoAndTaggerIdForUpdate(CLIP_NO, TAGGER_ID)).thenReturn(null);

        assertTrue(service.settleManualResult(msg("failed", "something crashed", null, null)));

        verify(clipTagHistoryRepository, never()).insert(any());
        verify(clipTagStatusRepository, never()).insert(any());
        verify(clipTagStatusRepository, never()).updateConverged(any());
    }

    @Test
    void alreadyTagged视同成功入账_errorCode留证() {
        when(clipTagStatusRepository.selectByClipNoAndTaggerIdForUpdate(CLIP_NO, TAGGER_ID)).thenReturn(null);

        assertTrue(service.settleManualResult(msg("failed", "ALREADY_TAGGED", VERSION, null)));

        ArgumentCaptor<TaggerClipTagHistoryDO> captor = ArgumentCaptor.forClass(TaggerClipTagHistoryDO.class);
        verify(clipTagHistoryRepository).insert(captor.capture());
        assertEquals("SUCCESS", captor.getValue().getExecStatus());
        assertEquals("ALREADY_TAGGED", captor.getValue().getErrorCode());
    }

    @Test
    void emptySession视同成功入账_error原文留证() {
        when(clipTagStatusRepository.selectByClipNoAndTaggerIdForUpdate(CLIP_NO, TAGGER_ID)).thenReturn(null);
        String emptySessionError = "没有处理任何 Clip，不能提交空 Session";

        assertTrue(service.settleManualResult(msg("failed", emptySessionError, null, VERSION)));

        ArgumentCaptor<TaggerClipTagHistoryDO> captor = ArgumentCaptor.forClass(TaggerClipTagHistoryDO.class);
        verify(clipTagHistoryRepository).insert(captor.capture());
        assertEquals("SUCCESS", captor.getValue().getExecStatus());
        assertEquals("EMPTY_SESSION", captor.getValue().getErrorCode());
        assertEquals(emptySessionError, captor.getValue().getErrorMessage());
    }

    @Test
    void 版本全缺失_警告跳过() {
        when(clipTagStatusRepository.selectByClipNoAndTaggerIdForUpdate(CLIP_NO, TAGGER_ID)).thenReturn(null);

        assertTrue(service.settleManualResult(msg("SUCCEEDED", null, null, null)));

        verify(clipTagHistoryRepository, never()).insert(any());
        verify(clipTagStatusRepository, never()).insert(any());
    }

    @Test
    void results为空且无兜底主体_无事可做返回true() {
        PipelineCallbackMessage msg = new PipelineCallbackMessage();
        msg.setPipelineId(PIPELINE_ID);
        msg.setInstanceCode(RUN_ID);

        assertTrue(service.settleManualResult(msg));

        verify(clipTagHistoryRepository, never()).insert(any());
        verify(clipTagStatusRepository, never()).insert(any());
    }

    @Test
    void results为空_item失败兜底全为失败_无事可做返回true() {
        PipelineCallbackMessage msg = new PipelineCallbackMessage();
        msg.setPipelineId(PIPELINE_ID);
        msg.setInstanceCode(RUN_ID);
        PipelineCallbackMessage.Inputs inputs = new PipelineCallbackMessage.Inputs();
        inputs.setClipNo(CLIP_NO);
        PipelineCallbackMessage.TaggerInput taggerInput = new PipelineCallbackMessage.TaggerInput();
        taggerInput.setTaggerKey(TAGGER_CODE);
        taggerInput.setVersion(VERSION);
        inputs.setTaggers(List.of(taggerInput));
        msg.setInputs(inputs);

        assertTrue(service.settleManualResult(msg));

        verify(clipTagHistoryRepository, never()).insert(any());
        verify(clipTagStatusRepository, never()).insert(any());
    }

    // ---------------- 前置校验 ----------------

    @Test
    void 双检_runRef已登记_转正常链路入账() {
        TaggerPipelineRunRefDO runRef = new TaggerPipelineRunRefDO();
        runRef.setId(9L);
        runRef.setPipelineId(PIPELINE_ID);
        runRef.setPipelineRunId(RUN_ID);
        runRef.setTriggerType("REALTIME");
        runRef.setTriggerMode("AUTO");
        when(pipelineRunRefRepository.selectByRun(PIPELINE_ID, RUN_ID)).thenReturn(runRef);
        when(pipelineRunRefRepository.selectById(9L)).thenReturn(runRef);
        when(clipTagStatusRepository.selectByClipNoAndTaggerIdForUpdate(CLIP_NO, TAGGER_ID)).thenReturn(null);

        assertTrue(service.settleManualResult(msg("SUCCEEDED", null, VERSION, VERSION)));

        // 正常链路特征：markCallbackReceived + history 落 run 的 trigger（非 BACKFILL/MANUAL）
        verify(pipelineRunRefRepository).markCallbackReceived(9L);
        ArgumentCaptor<TaggerClipTagHistoryDO> captor = ArgumentCaptor.forClass(TaggerClipTagHistoryDO.class);
        verify(clipTagHistoryRepository).insert(captor.capture());
        assertEquals("REALTIME", captor.getValue().getTriggerType());
        assertEquals("AUTO", captor.getValue().getTriggerMode());
    }

    @Test
    void 双检_runRef未登记_走手动入账() {
        when(clipTagStatusRepository.selectByClipNoAndTaggerIdForUpdate(CLIP_NO, TAGGER_ID)).thenReturn(null);

        assertTrue(service.settleManualResult(msg("SUCCEEDED", null, VERSION, VERSION)));

        verify(pipelineRunRefRepository, never()).markCallbackReceived(anyLong());
        ArgumentCaptor<TaggerClipTagHistoryDO> captor = ArgumentCaptor.forClass(TaggerClipTagHistoryDO.class);
        verify(clipTagHistoryRepository).insert(captor.capture());
        assertEquals("BACKFILL", captor.getValue().getTriggerType());
        assertEquals("MANUAL", captor.getValue().getTriggerMode());
    }

    @Test
    void taggerCode未登记_整条留人工返回false() {
        when(taggerRepository.selectByCode(TAGGER_CODE)).thenReturn(null);

        assertFalse(service.settleManualResult(msg("SUCCEEDED", null, VERSION, VERSION)));

        verify(clipTagHistoryRepository, never()).insert(any());
        verify(clipTagStatusRepository, never()).insert(any());
    }

    @Test
    void pipeline绑定不一致_仍入账_实际pipeline留证() {
        when(clipTagStatusRepository.selectByClipNoAndTaggerIdForUpdate(CLIP_NO, TAGGER_ID)).thenReturn(null);
        TaggerDO rebound = tagger();
        rebound.setPipelineId("p2");
        when(taggerRepository.selectByCode(TAGGER_CODE)).thenReturn(rebound);

        // 手动发起可能由非当前绑定 pipeline 执行，结果可信照常入账（与正常链路 fail-closed 不同）
        assertTrue(service.settleManualResult(msg("SUCCEEDED", null, VERSION, VERSION)));

        ArgumentCaptor<TaggerClipTagHistoryDO> captor = ArgumentCaptor.forClass(TaggerClipTagHistoryDO.class);
        verify(clipTagHistoryRepository).insert(captor.capture());
        assertEquals(PIPELINE_ID, captor.getValue().getPipelineId());
        assertEquals(TAGGER_ID, captor.getValue().getTaggerId());
    }

    @Test
    void 正常链路_tagger改绑_仍入账_实际pipeline留证() {
        TaggerPipelineRunRefDO runRef = new TaggerPipelineRunRefDO();
        runRef.setId(9L);
        runRef.setPipelineId(PIPELINE_ID);
        runRef.setPipelineRunId(RUN_ID);
        runRef.setTriggerType("REALTIME");
        runRef.setTriggerMode("AUTO");
        runRef.setDeclaredVersions("{\"100\":\"v1.2\"}");
        when(pipelineRunRefRepository.selectByRun(PIPELINE_ID, RUN_ID)).thenReturn(runRef);
        when(pipelineRunRefRepository.selectById(9L)).thenReturn(runRef);
        when(clipTagStatusRepository.selectByClipNoAndTaggerIdForUpdate(CLIP_NO, TAGGER_ID)).thenReturn(null);
        TaggerDO rebound = tagger();
        rebound.setPipelineId("p2");
        when(taggerRepository.selectByCode(TAGGER_CODE)).thenReturn(rebound);

        // run_ref 已佐证本系统确向 PIPELINE_ID 发起，发起后改绑不影响入账（与手动链路一致仅告警留证）
        assertTrue(service.settleManualResult(msg("SUCCEEDED", null, VERSION, VERSION)));

        ArgumentCaptor<TaggerClipTagHistoryDO> captor = ArgumentCaptor.forClass(TaggerClipTagHistoryDO.class);
        verify(pipelineRunRefRepository).markCallbackReceived(9L);
        verify(clipTagStatusRepository).insert(any());
        verify(clipTagHistoryRepository).insert(captor.capture());
        TaggerClipTagHistoryDO history = captor.getValue();
        assertEquals(PIPELINE_ID, history.getPipelineId());
        assertEquals("SUCCESS", history.getExecStatus());
    }

    @Test
    void 幂等查重命中_跳过() {
        when(clipTagHistoryRepository.countByIdempotency(RUN_ID, CLIP_NO, TAGGER_ID)).thenReturn(1L);

        assertTrue(service.settleManualResult(msg("SUCCEEDED", null, VERSION, VERSION)));

        verify(clipTagHistoryRepository, never()).insert(any());
        verify(clipTagStatusRepository, never()).insert(any());
    }

    // ---------------- history 落值 ----------------

    @Test
    void history落值_BACKFILL_MANUAL_无本系统发起事实() {
        when(clipTagStatusRepository.selectByClipNoAndTaggerIdForUpdate(CLIP_NO, TAGGER_ID)).thenReturn(null);

        // 实际版本缺失回退 inputs 声明版本
        assertTrue(service.settleManualResult(msg("SUCCEEDED", null, null, VERSION)));

        ArgumentCaptor<TaggerClipTagHistoryDO> captor = ArgumentCaptor.forClass(TaggerClipTagHistoryDO.class);
        verify(clipTagHistoryRepository).insert(captor.capture());
        TaggerClipTagHistoryDO history = captor.getValue();
        assertEquals("BACKFILL", history.getTriggerType());
        assertEquals("MANUAL", history.getTriggerMode());
        assertNull(history.getBatchId());
        assertNull(history.getSourceTaskId());
        assertNull(history.getDispatchedAt());
        assertEquals(VERSION, history.getTaggerVersion());
        assertNull(history.getActualCodeVersion());
        assertEquals(TAGGER_ID, history.getTaggerId());
        assertEquals(TAGGER_CODE, history.getTaggerCode());
        assertEquals(CLIP_NO, history.getClipNo());
        assertEquals(PIPELINE_ID, history.getPipelineId());
        assertEquals(RUN_ID, history.getPipelineRunId());
        assertEquals("SUCCESS", history.getExecStatus());
    }
}

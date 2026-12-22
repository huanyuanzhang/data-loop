package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.controller.vo.tagger.TaggerCallbackRecordPageRespVO;
import com.deepway.adc.datamini.controller.vo.tagger.TaggerCallbackRecordRespVO;
import com.deepway.adc.datamini.dal.dataobject.TaggerCallbackRecordDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerDO;
import com.deepway.adc.datamini.mq.message.PipelineCallbackMessage;
import com.deepway.adc.datamini.repository.TaggerCallbackRecordRepository;
import com.deepway.adc.datamini.repository.TaggerRepository;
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
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 回调到达记录单元测试（doc/tagger-error-notice-design.md）：
 * 逐 result 展开与字段归一（fail-closed / 错误码关键词 / 版本原样 / EMPTY_SESSION 视同成功）、
 * item 失败兜底、无主体哨兵行、未登记 tagger 照常记录、页内去重、error_message 截断。
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class TaggerCallbackRecordServiceTest {

    private static final String PIPELINE_ID = "p1";
    private static final String RUN_ID = "run-1";
    private static final String CLIP_NO = "clip-1";

    @Mock
    private TaggerCallbackRecordRepository callbackRecordRepository;
    @Mock
    private TaggerRepository taggerRepository;

    private TaggerCallbackRecordService service;

    @BeforeEach
    void setUp() {
        service = new TaggerCallbackRecordService(callbackRecordRepository, taggerRepository);
        when(taggerRepository.selectByCodes(anyList())).thenAnswer(inv -> {
            List<String> codes = inv.getArgument(0);
            return codes.stream().filter("weather"::equals).map(code -> {
                TaggerDO tagger = new TaggerDO();
                tagger.setId(100L);
                tagger.setTaggerCode(code);
                return tagger;
            }).toList();
        });
    }

    private PipelineCallbackMessage message(List<PipelineCallbackMessage.TaggerResult> results) {
        PipelineCallbackMessage msg = new PipelineCallbackMessage();
        msg.setPipelineId(PIPELINE_ID);
        msg.setInstanceCode(RUN_ID);
        PipelineCallbackMessage.Outputs outputs = new PipelineCallbackMessage.Outputs();
        outputs.setClipNo(CLIP_NO);
        outputs.setResults(results);
        msg.setOutputs(outputs);
        return msg;
    }

    private PipelineCallbackMessage.TaggerResult result(String tagger, String status, String error, String version) {
        PipelineCallbackMessage.TaggerResult r = new PipelineCallbackMessage.TaggerResult();
        r.setTagger(tagger);
        r.setStatus(status);
        r.setError(error);
        r.setTaggerVersion(version);
        return r;
    }

    @SuppressWarnings("unchecked")
    private List<TaggerCallbackRecordDO> capturedRecords() {
        ArgumentCaptor<List<TaggerCallbackRecordDO>> captor = ArgumentCaptor.forClass(List.class);
        verify(callbackRecordRepository).insertIgnoreBatch(captor.capture());
        return captor.getValue();
    }

    @Test
    void expandsResultsAndNormalizesFields() {
        service.record(message(List.of(
                result("weather", "succeeded", null, "v1.2"),
                result("road", "failed", "clip not found: xxx", "v1.0"))));

        List<TaggerCallbackRecordDO> records = capturedRecords();
        assertEquals(2, records.size());
        TaggerCallbackRecordDO success = records.get(0);
        assertEquals(PIPELINE_ID, success.getPipelineId());
        assertEquals(RUN_ID, success.getPipelineRunId());
        assertEquals(CLIP_NO, success.getClipNo());
        assertEquals("weather", success.getTaggerCode());
        assertEquals(100L, success.getTaggerId());
        assertEquals("SUCCESS", success.getExecStatus());
        assertNull(success.getErrorCode());
        assertNull(success.getErrorMessage());
        assertEquals("v1.2", success.getActualVersion());

        TaggerCallbackRecordDO failed = records.get(1);
        assertEquals("road", failed.getTaggerCode());
        assertNull(failed.getTaggerId());
        assertEquals("FAILED", failed.getExecStatus());
        assertEquals("CLIP_NOT_FOUND", failed.getErrorCode());
        assertEquals("clip not found: xxx", failed.getErrorMessage());
        assertEquals("v1.0", failed.getActualVersion());
    }

    @Test
    void unknownStatusFailsClosed() {
        service.record(message(List.of(result("weather", "weird-status", null, null))));
        assertEquals("FAILED", capturedRecords().get(0).getExecStatus());
    }

    @Test
    void successVariantsNormalized() {
        service.record(message(List.of(result("weather", "SUCCESS", null, null))));
        assertEquals("SUCCESS", capturedRecords().get(0).getExecStatus());
    }

    @Test
    void alreadyTaggedErrorRecordedAsFailedRawConclusion() {
        // ALREADY_TAGGED 仍记平台原始失败结论（视同成功是账本语义，不在本表判定）
        service.record(message(List.of(result("weather", "failed", "already tagged", "v1.2"))));
        TaggerCallbackRecordDO record = capturedRecords().get(0);
        assertEquals("FAILED", record.getExecStatus());
        assertEquals("ALREADY_TAGGED", record.getErrorCode());
    }

    @Test
    void emptySessionRecordedAsSuccess() {
        // EMPTY_SESSION 视同成功（对齐消费侧）：未输出标签结果非异常，不计入失败监控，但留码留证
        service.record(message(List.of(result("weather", "failed", "没有处理任何 Clip，不能提交空 Session", "v1.2"))));
        TaggerCallbackRecordDO record = capturedRecords().get(0);
        assertEquals("SUCCESS", record.getExecStatus());
        assertEquals("EMPTY_SESSION", record.getErrorCode());
        assertEquals("没有处理任何 Clip，不能提交空 Session", record.getErrorMessage());
    }

    @Test
    void itemFailureFallsBackToInputsTaggers() {
        PipelineCallbackMessage msg = message(null);
        msg.setStatus("FAILED");
        PipelineCallbackMessage.Inputs inputs = new PipelineCallbackMessage.Inputs();
        inputs.setClipNo(CLIP_NO);
        PipelineCallbackMessage.TaggerInput input = new PipelineCallbackMessage.TaggerInput();
        input.setTaggerKey("weather");
        input.setVersion("v1.2");
        inputs.setTaggers(List.of(input));
        msg.setInputs(inputs);

        service.record(msg);

        List<TaggerCallbackRecordDO> records = capturedRecords();
        assertEquals(1, records.size());
        assertEquals("weather", records.get(0).getTaggerCode());
        assertEquals("FAILED", records.get(0).getExecStatus());
        assertEquals(100L, records.get(0).getTaggerId());
    }

    @Test
    void noResultsNoInputsRecordsSentinelRow() {
        PipelineCallbackMessage msg = message(null);
        msg.setStatus("FAILED");
        msg.setErrorMessage("platform stack trace");

        service.record(msg);

        List<TaggerCallbackRecordDO> records = capturedRecords();
        assertEquals(1, records.size());
        assertEquals("", records.get(0).getTaggerCode());
        assertNull(records.get(0).getTaggerId());
        assertEquals("FAILED", records.get(0).getExecStatus());
        assertEquals("OTHER", records.get(0).getErrorCode());
        assertEquals("platform stack trace", records.get(0).getErrorMessage());
    }

    @Test
    void duplicateTaggerCodesDedupedWithinMessage() {
        service.record(message(List.of(
                result("weather", "failed", "err1", null),
                result("weather", "succeeded", null, "v1.2"))));
        assertEquals(1, capturedRecords().size());
    }

    @Test
    void nullTaggerCodeNormalizedToSentinel() {
        service.record(message(List.of(result(null, "failed", "err", null))));
        assertEquals("", capturedRecords().get(0).getTaggerCode());
    }

    @Test
    void errorMessageTruncatedTo1024() {
        String longError = "x".repeat(2000);
        service.record(message(List.of(result("weather", "failed", longError, null))));
        assertEquals(1024, capturedRecords().get(0).getErrorMessage().length());
        assertTrue(capturedRecords().get(0).getErrorMessage().startsWith("xxx"));
    }

    @Test
    void pageFailedRecordsClampsPagingAndNormalizesFilters() {
        TaggerCallbackRecordDO record = new TaggerCallbackRecordDO();
        record.setId(7L);
        record.setPipelineRunId(RUN_ID);
        record.setClipNo(CLIP_NO);
        record.setTaggerCode("weather");
        record.setExecStatus("FAILED");
        record.setErrorMessage("standardization output is missing for clip c1");
        // pageNo=2 / pageSize=1000 → size 收敛 200、offset=(2-1)*200=200；过滤值去首尾空白后下推
        when(callbackRecordRepository.selectFailedPage("weather", "clip-",
                "standardization output is missing for clip", 200, 200)).thenReturn(List.of(record));
        when(callbackRecordRepository.countFailedPage("weather", "clip-",
                "standardization output is missing for clip")).thenReturn(1L);

        TaggerCallbackRecordPageRespVO page = service.pageFailedRecords(" weather ", " clip- ",
                "  standardization output is missing for clip  ", 2, 1000);

        assertEquals(1L, page.getTotal());
        assertEquals(1, page.getRows().size());
        TaggerCallbackRecordRespVO row = page.getRows().get(0);
        assertEquals(7L, row.getId());
        assertEquals(CLIP_NO, row.getClipNo());
        assertEquals("weather", row.getTaggerCode());
        assertEquals("FAILED", row.getExecStatus());
        assertEquals("standardization output is missing for clip c1", row.getErrorMessage());
    }

    @Test
    void pageFailedRecordsBlankFiltersNotPushedDown() {
        // 空白过滤不下推（null），pageNo=0 收敛首页 offset=0，pageSize 默认 20
        when(callbackRecordRepository.selectFailedPage(null, null, null, 20, 0)).thenReturn(List.of());
        when(callbackRecordRepository.countFailedPage(null, null, null)).thenReturn(0L);

        TaggerCallbackRecordPageRespVO page = service.pageFailedRecords("  ", "", null, 0, 20);

        assertEquals(0L, page.getTotal());
        assertTrue(page.getRows().isEmpty());
    }
}

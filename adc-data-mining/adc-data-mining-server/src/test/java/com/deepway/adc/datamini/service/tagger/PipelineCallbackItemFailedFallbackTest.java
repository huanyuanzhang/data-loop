package com.deepway.adc.datamini.service.tagger;

import com.deepway.adc.datamini.framework.util.JsonUtils;
import com.deepway.adc.datamini.mq.message.PipelineCallbackMessage;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * item 级失败回调兜底单元测试（§8.2）：
 * outputs 为空时 clip_no 回退 inputs.clip_no；无 results 按 inputs.taggers 构造失败结果入账
 */
class PipelineCallbackItemFailedFallbackTest {

    /** 平台 item 失败实际报文（status=FAILED，outputs 空，error_message 为运行时堆栈，message_key 等未知字段由 Jackson 忽略） */
    private static final String ITEM_FAILED_JSON = "{"
            + "\"event_type\":\"pipeline_item_finished\","
            + "\"pipeline_id\":\"c3e90e8e-02d0-4424-b7b7-1d9c70bad616\","
            + "\"pipeline_name\":\"tagger-v0\","
            + "\"instance_code\":\"pipe_run_20260909181545326\","
            + "\"message_key\":\"pipeline_c3e90e8e_instance_1893_item_item_000001\","
            + "\"node_id\":\"node-4\","
            + "\"status\":\"FAILED\","
            + "\"attempt\":1,"
            + "\"started_at_ms\":1788948964094,"
            + "\"finished_at_ms\":1788948967437,"
            + "\"inputs\":{\"vin\":\"vehicle_id\",\"clip_no\":\"clip_no_2\","
            + "\"taggers\":[{\"version\":\"v1.0\",\"taggerKey\":\"LaneTagger\"}]},"
            + "\"outputs\":{},"
            + "\"error_message\":\"ray::_run_one_item_attempt() ...\""
            + "}";

    @Test
    void itemFailedMessageResolvesClipNoFromInputs() throws Exception {
        PipelineCallbackMessage msg = JsonUtils.getMapper()
                .readValue(ITEM_FAILED_JSON, PipelineCallbackMessage.class);
        assertEquals("pipe_run_20260909181545326", msg.getPipelineRunId());
        // outputs 为空：clip_no 回退取 inputs.clip_no 对应到具体 clip
        assertEquals("clip_no_2", msg.getClipNo());
        // outputs 无逐 tagger 结果明细（由入账服务按 inputs.taggers 兜底）
        assertNull(msg.getResults());
        assertEquals("FAILED", msg.getStatus());
    }

    @Test
    void clipNoPrefersOutputsOverInputs() {
        PipelineCallbackMessage msg = new PipelineCallbackMessage();
        PipelineCallbackMessage.Inputs inputs = new PipelineCallbackMessage.Inputs();
        inputs.setClipNo("inputs_no");
        msg.setInputs(inputs);
        // outputs.clip_no 存在时优先（正常链路取值来源不变）
        PipelineCallbackMessage.Outputs outputs = new PipelineCallbackMessage.Outputs();
        outputs.setClipNo("outputs_no");
        msg.setOutputs(outputs);
        assertEquals("outputs_no", msg.getClipNo());
    }

    @Test
    void buildItemFailedResultsFromInputsTaggers() {
        PipelineCallbackMessage msg = new PipelineCallbackMessage();
        PipelineCallbackMessage.Inputs inputs = new PipelineCallbackMessage.Inputs();
        PipelineCallbackMessage.TaggerInput tagger = new PipelineCallbackMessage.TaggerInput();
        tagger.setTaggerKey("LaneTagger");
        tagger.setVersion("v1.0");
        inputs.setTaggers(List.of(tagger));
        msg.setInputs(inputs);

        List<PipelineCallbackMessage.TaggerResult> results = PipelineCallbackService.buildItemFailedResults(msg);
        assertEquals(1, results.size());
        assertEquals("LaneTagger", results.get(0).getTagger());
        // 非 SUCCEEDED/SUCCESS 即按失败入账（fail-closed；构造值对齐平台小写风格）
        assertEquals("failed", results.get(0).getStatus());
        // 平台 error_message 运行时堆栈暂不使用；构造详情注明 outputs 为空（错误码归 OTHER）
        assertEquals("failed，outputs 为空", results.get(0).getError());
    }

    @Test
    void buildItemFailedResultsEmptyWhenInputsMissing() {
        PipelineCallbackMessage msg = new PipelineCallbackMessage();
        assertTrue(PipelineCallbackService.buildItemFailedResults(msg).isEmpty());

        PipelineCallbackMessage.Inputs inputs = new PipelineCallbackMessage.Inputs();
        msg.setInputs(inputs);
        assertTrue(PipelineCallbackService.buildItemFailedResults(msg).isEmpty());
    }
}

package com.deepway.adc.datamini.mq.message;

import com.deepway.adc.datamini.framework.util.JsonUtils;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

/**
 * ClipCreated 事件反序列化回归测试：
 * inputs/outputs 值结构随上游流水线自由演化（如 alignment_profiles 为数组），
 * 字段须为 Map&lt;String, Object&gt;，否则消费者对反序列化失败按"丢弃"处理、事件被静默吞掉
 */
class ClipCreatedMessageDeserializationTest {

    /** 平台 clip_standardize 实际报文形态：inputs.alignment_profiles 为数组（历史 bug：Map&lt;String,String&gt; 时抛 MismatchedInputException） */
    private static final String CLIP_CREATED_JSON = "{"
            + "\"event_type\":\"pipeline_item_finished\","
            + "\"pipeline_name\":\"clip_standardize\","
            + "\"status\":\"SUCCEEDED\","
            + "\"inputs\":{\"vin\":\"vehicle_id\","
            + "\"alignment_profiles\":[\"standardize-v1\",\"calibrate-v1\"]},"
            + "\"outputs\":{\"clip_no\":\"clip_20260917001\"}"
            + "}";

    @Test
    void arrayValueInInputsDoesNotBreakDeserialization() throws Exception {
        ClipCreatedMessage msg = JsonUtils.getMapper()
                .readValue(CLIP_CREATED_JSON, ClipCreatedMessage.class);
        assertEquals(List.of("standardize-v1", "calibrate-v1"), msg.getInputs().get("alignment_profiles"));
        // outputs.clip_no 为字符串：取值链路不变
        assertEquals("clip_20260917001", msg.getClipNo());
    }

    @Test
    void clipNoMissingWhenOutputsHasNoClipNo() throws Exception {
        ClipCreatedMessage msg = JsonUtils.getMapper().readValue(
                "{\"inputs\":{\"alignment_profiles\":[\"a\"]},\"outputs\":{}}", ClipCreatedMessage.class);
        assertNull(msg.getClipNo());
    }
}

package com.deepway.adc.data.collection.service.tagging;

import com.deepway.adc.data.collection.dal.dataobject.tagging.TagClipDO;
import com.deepway.adc.data.collection.enums.tagging.TagClipMatchStatusEnum;
import com.deepway.adc.data.collection.mq.message.tagging.ClipStandardizeCallbackMessage;
import com.deepway.adc.data.collection.service.dto.tagging.ClipMatchResultDTO;
import com.deepway.adc.data.collection.service.tagging.support.ClipMatchEngine;
import com.deepway.adc.data.collection.service.tagging.support.ClipNoParser;
import com.deepway.adc.data.collection.service.tagging.support.TagResultRpcManager;
import com.deepway.adc.data.collection.repository.tagging.TagClipRepository;
import com.deepway.adc.framework.common.util.json.JsonUtils;
import com.deepway.adc.data.collection.service.tagging.support.TagClipMatchLockManager;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import java.util.function.Supplier;
import static org.mockito.Mockito.lenient;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * CLIP 标准化回调消费链路单测：用真实报文验证解析、clip_no 提取、精简消息体、状态过滤与名字冲突守卫。
 * 不依赖 Spring / DB / MQ，纯 Mockito。
 */
@ExtendWith(MockitoExtension.class)
class TagClipCallbackTest {

    private static final String SAMPLE_PATH = "/tagging/clip_standardize_callback_sample.json";
    private static final String EXPECT_CLIP_NO = "clip_E2521_1454_20260805_20260805161554978_20260805161624978";

    @Mock
    private TagClipRepository tagClipRepository;
    @Mock
    private ClipMatchEngine clipMatchEngine;
    @Mock
    private TagResultRpcManager tagResultRpcManager;

    @Mock
    private TagClipMatchLockManager tagClipMatchLockManager;

    @InjectMocks
    private TagClipServiceImpl tagClipService;

    @BeforeEach
    void configureLock() {
        lenient().when(tagClipMatchLockManager.execute(anyString(), any())).thenAnswer(invocation -> invocation.<Supplier<?>>getArgument(1).get());
    }

    private static String loadSample() {
        try (InputStream in = TagClipCallbackTest.class.getResourceAsStream(SAMPLE_PATH)) {
            return new String(in.readAllBytes(), StandardCharsets.UTF_8);
        } catch (Exception e) {
            throw new IllegalStateException("加载样例报文失败", e);
        }
    }

    @Test
    void parseRealMessage_mapsExpectedFields() {
        ClipStandardizeCallbackMessage msg = JsonUtils.parseObject(loadSample(), ClipStandardizeCallbackMessage.class);
        assertEquals("pipeline_item_finished", msg.getEventType());
        assertEquals("clip_standardize", msg.getPipelineName());
        assertEquals("SUCCEEDED", msg.getStatus());
        assertEquals(EXPECT_CLIP_NO, msg.getItemKey());
        assertEquals("pipe_run_20260917151952978", msg.getInstanceCode());
        assertEquals(EXPECT_CLIP_NO, msg.getInputs().getClipNo());
        assertEquals(EXPECT_CLIP_NO, msg.getOutputs().getClipNo());
        assertEquals("20260917152549143", msg.getOutputs().getStandardizationVersion());
    }

    @Test
    void clipNoParser_extractsVehicleDateAndTimes() {
        ClipNoParser.ClipNoMeta meta = ClipNoParser.parse(EXPECT_CLIP_NO);
        assertEquals("E2521_1454", meta.vehicleNo());
        assertEquals(LocalDate.of(2026, 8, 5), meta.bizDate());
        assertEquals(1785917754978L, meta.startTime());
        assertEquals(1785917784978L, meta.endTime());
        assertEquals(30000L, meta.endTime() - meta.startTime());
    }

    @Test
    void handleClipCallback_success_insertsLedgerWithCompactBody() {
        when(tagClipRepository.selectByClipId(EXPECT_CLIP_NO)).thenReturn(null);
        when(clipMatchEngine.match(any(TagClipDO.class), any())).thenReturn(ClipMatchResultDTO.noHit());
        when(tagResultRpcManager.deleteByClip(EXPECT_CLIP_NO)).thenReturn(0);

        tagClipService.handleClipCallback(loadSample(), "pipe_run_20260917151952978");

        ArgumentCaptor<TagClipDO> insertCaptor = ArgumentCaptor.forClass(TagClipDO.class);
        verify(tagClipRepository).insert(insertCaptor.capture());
        TagClipDO saved = insertCaptor.getValue();
        assertEquals(EXPECT_CLIP_NO, saved.getClipId());
        assertEquals("E2521_1454", saved.getVehicleNo());
        assertEquals(LocalDate.of(2026, 8, 5), saved.getBizDate());
        assertEquals(1785917754978L, saved.getStartTime());
        assertEquals(1785917784978L, saved.getEndTime());
        assertEquals(30000L, saved.getDurationMs());
        assertEquals("clip_standardize", saved.getClipSource());
        assertEquals("pipe_run_20260917151952978", saved.getMsgId());
        assertEquals(TagClipMatchStatusEnum.PENDING.getCode(), saved.getMatchStatus());

        // msg_body 为建模字段的消息体（artifacts 等大块被 @JsonIgnoreProperties 忽略），远小于原始 110KB。
        String body = saved.getMsgBody();
        assertTrue(body.length() < 5000, "消息体应远小于原始报文，实际=" + body.length());
        assertTrue(body.contains(EXPECT_CLIP_NO));
        assertTrue(body.contains("pipe_run_20260917151952978"));
        assertFalse(body.contains("artifacts"));

        // 匹配后回填状态为无命中。
        ArgumentCaptor<TagClipDO> updateCaptor = ArgumentCaptor.forClass(TagClipDO.class);
        verify(tagClipRepository).update(updateCaptor.capture());
        assertEquals(TagClipMatchStatusEnum.NO_HIT.getCode(), updateCaptor.getValue().getMatchStatus());
    }

    @Test
    void handleClipCallback_nonSucceeded_skips() {
        String body = "{\"event_type\":\"pipeline_item_finished\",\"pipeline_name\":\"clip_standardize\",\"status\":\"FAILED\",\"item_key\":\"" + EXPECT_CLIP_NO + "\",\"error_message\":\"boom\"}";
        tagClipService.handleClipCallback(body, "msg_failed");
        verify(tagClipRepository, never()).insert(any());
        verify(clipMatchEngine, never()).match(any(), any());
    }

    @Test
    void handleClipCallback_nameConflict_discards() {
        String body = "{\"status\":\"SUCCEEDED\",\"pipeline_name\":\"clip_standardize\",\"item_key\":\"" + EXPECT_CLIP_NO + "\",\"inputs\":{\"clip_no\":\"clip_XXXX_9999_20260805_20260805161554978_20260805161624978\"}}";
        tagClipService.handleClipCallback(body, "msg_conflict");
        verify(tagClipRepository, never()).insert(any());
        verify(clipMatchEngine, never()).match(any(), any());
    }

    @Test
    void handleClipCallback_blankBody_noInsert() {
        tagClipService.handleClipCallback("", "msg_blank");
        verify(tagClipRepository, never()).insert(any());
    }
}

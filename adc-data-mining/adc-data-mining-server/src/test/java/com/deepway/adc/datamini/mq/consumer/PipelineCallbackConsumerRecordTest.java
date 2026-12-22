package com.deepway.adc.datamini.mq.consumer;

import com.deepway.adc.datamini.config.TaggerProperties;
import com.deepway.adc.datamini.framework.util.JsonUtils;
import com.deepway.adc.datamini.mq.message.PipelineCallbackMessage;
import com.deepway.adc.datamini.service.tagger.PipelineCallbackService;
import com.deepway.adc.datamini.service.tagger.TaggerCallbackRecordService;
import com.deepway.adc.datamini.service.tagger.TaggerPendingEventService;
import org.apache.rocketmq.client.apis.consumer.ConsumeResult;
import org.apache.rocketmq.client.apis.message.MessageId;
import org.apache.rocketmq.client.apis.message.MessageView;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.junit.jupiter.MockitoSettings;
import org.mockito.quality.Strictness;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * 回调消费者到达记录联动测试（doc/tagger-error-notice-design.md）：
 * record 在路由（handleCallback / pending_event 隔离）之前执行；
 * record 抛异常不阻断消费主链路（可观测性让位于可用性）。
 */
@ExtendWith(MockitoExtension.class)
@MockitoSettings(strictness = Strictness.LENIENT)
class PipelineCallbackConsumerRecordTest {

    @Mock
    private PipelineCallbackService pipelineCallbackService;
    @Mock
    private TaggerCallbackRecordService callbackRecordService;
    @Mock
    private TaggerPendingEventService pendingEventService;
    @Mock
    private MessageView messageView;
    @Mock
    private MessageId messageId;

    private PipelineCallbackConsumer consumer;
    private PipelineCallbackMessage message;

    @BeforeEach
    void setUp() throws Exception {
        consumer = new PipelineCallbackConsumer(pipelineCallbackService, callbackRecordService,
                pendingEventService, new TaggerProperties());
        message = new PipelineCallbackMessage();
        message.setPipelineId("p1");
        message.setInstanceCode("run-1");
        PipelineCallbackMessage.Outputs outputs = new PipelineCallbackMessage.Outputs();
        outputs.setClipNo("clip-1");
        PipelineCallbackMessage.TaggerResult result = new PipelineCallbackMessage.TaggerResult();
        result.setTagger("weather");
        result.setStatus("succeeded");
        outputs.setResults(List.of(result));
        message.setOutputs(outputs);
        String json = JsonUtils.getMapper().writeValueAsString(message);
        when(messageView.getBody()).thenReturn(ByteBuffer.wrap(json.getBytes(StandardCharsets.UTF_8)));
        when(messageView.getMessageId()).thenReturn(messageId);
        when(messageView.getDeliveryAttempt()).thenReturn(1);
    }

    @Test
    void recordRunsBeforeRouting() {
        when(pipelineCallbackService.handleCallback(any())).thenReturn(true);

        ConsumeResult result = consumer.consume(messageView);

        assertEquals(ConsumeResult.SUCCESS, result);
        InOrder order = inOrder(callbackRecordService, pipelineCallbackService);
        order.verify(callbackRecordService).record(any(PipelineCallbackMessage.class));
        order.verify(pipelineCallbackService).handleCallback(any(PipelineCallbackMessage.class));
        verify(pendingEventService, never()).saveCallback(anyString(), anyString(), anyString(), anyString(),
                anyString(), any());
    }

    @Test
    void recordFailureDoesNotBlockSettlement() {
        doThrow(new RuntimeException("record db down")).when(callbackRecordService).record(any());
        when(pipelineCallbackService.handleCallback(any())).thenReturn(true);

        ConsumeResult result = consumer.consume(messageView);

        assertEquals(ConsumeResult.SUCCESS, result);
        verify(pipelineCallbackService).handleCallback(any(PipelineCallbackMessage.class));
    }

    @Test
    void unregisteredRunStillRecordedThenIsolated() {
        when(pipelineCallbackService.handleCallback(any())).thenReturn(false);

        ConsumeResult result = consumer.consume(messageView);

        assertEquals(ConsumeResult.SUCCESS, result);
        verify(callbackRecordService).record(any(PipelineCallbackMessage.class));
        verify(pendingEventService).saveCallback(anyString(), anyString(), anyString(), anyString(),
                anyString(), any(PipelineCallbackMessage.class));
    }
}

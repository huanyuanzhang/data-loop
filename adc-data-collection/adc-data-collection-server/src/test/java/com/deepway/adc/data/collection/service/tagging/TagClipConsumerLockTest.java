package com.deepway.adc.data.collection.service.tagging;

import com.deepway.adc.data.collection.enums.tagging.TagErrorCodeConstants;
import com.deepway.adc.data.collection.framework.datalake.config.DataLakeProperties;
import com.deepway.adc.data.collection.mq.consumer.ClipStandardizeCallbackConsumer;
import com.deepway.adc.framework.common.exception.ErrorCode;
import org.apache.rocketmq.client.apis.consumer.ConsumeResult;
import org.apache.rocketmq.client.apis.message.MessageView;
import org.junit.jupiter.api.Test;
import org.springframework.test.util.ReflectionTestUtils;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Optional;

import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

class TagClipConsumerLockTest {

    @Test
    void lockFailuresAreNeverAcknowledgedEvenAfterBusinessRetryLimit() {
        TagClipService service = mock(TagClipService.class);
        DataLakeProperties properties = new DataLakeProperties();
        properties.setMqClipTagMaxRetry(1);
        ClipStandardizeCallbackConsumer consumer = new ClipStandardizeCallbackConsumer();
        ReflectionTestUtils.setField(consumer, "tagClipService", service);
        ReflectionTestUtils.setField(consumer, "dataLakeProperties", properties);
        MessageView message = mock(MessageView.class);
        when(message.getTag()).thenReturn(Optional.empty());
        when(message.getDeliveryAttempt()).thenReturn(100);
        when(message.getBody()).thenAnswer(invocation -> ByteBuffer.wrap("{}".getBytes(StandardCharsets.UTF_8)));
        List<ErrorCode> errors = List.of(TagErrorCodeConstants.TAG_CLIP_MATCH_BUSY, TagErrorCodeConstants.TAG_CLIP_MATCH_INTERRUPTED, TagErrorCodeConstants.TAG_CLIP_MATCH_LOCK_UNAVAILABLE);
        for (ErrorCode error : errors) {
            doThrow(exception(error)).when(service).handleClipCallback(anyString(), anyString());
            assertEquals(ConsumeResult.FAILURE, consumer.consume(message));
        }
        // 其他已有业务失败仍保持原本重试耗尽后确认的行为。
        doThrow(new IllegalStateException("existing business failure")).when(service).handleClipCallback(anyString(), anyString());
        assertEquals(ConsumeResult.SUCCESS, consumer.consume(message));
    }
}

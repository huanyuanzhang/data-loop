package com.deepway.adc.data.collection.service.trigger;

import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerEventDO;
import com.deepway.adc.data.collection.enums.trigger.TriggerEventStatus;
import com.deepway.adc.data.collection.framework.kafka.core.TriggerKafkaDownlinkPublisher;
import com.fasterxml.jackson.core.JsonProcessingException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.OBJECT_MAPPER;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.defaultString;

/**
 * Trigger 车端下行消息统一发布组件：配置下发、事件 ack、上传授权等共用。
 */
@Component
@RequiredArgsConstructor
@Slf4j
public class TriggerDownlinkPublisher {

    private static final int DOWNLINK_MAX_ATTEMPTS = 3;

    private final TriggerKafkaDownlinkPublisher triggerKafkaDownlinkPublisher;

    public void publishEventAck(TriggerEventDO event, TriggerEventStatus status, String uploadTaskId, String errorReason, String upstreamMessageId) {
        publishEventAck(event.getVehicleId(), event, status, uploadTaskId, errorReason, upstreamMessageId);
    }

    public void publishEventAck(String vehicleId, TriggerEventDO event, TriggerEventStatus status, String uploadTaskId, String errorReason, String upstreamMessageId) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("event_id", event.getEventId());
        body.put("status", status.getCode());
        body.put("upload_task_id", defaultString(uploadTaskId, ""));
        body.put("pingcode_issue_id", defaultString(event.getPingcodeId(), ""));
        body.put("error_reason", defaultString(errorReason, ""));
        // 回传上行消息的 message_id，供车端关联请求
        if (StringUtils.hasText(upstreamMessageId)) {
            body.put("message_id", upstreamMessageId);
        }
        publishDownlink(vehicleId, "event/ack", body);
    }

    public void publishDownlink(String vehicleId, String messageType, Map<String, Object> body) {
        Map<String, Object> payloadBody = new LinkedHashMap<>(body);
        payloadBody.putIfAbsent("message_id", UUID.randomUUID().toString());
        publishIovDownlink(vehicleId, messageType, toIovDownlinkPayload(vehicleId, messageType, payloadBody, null));
    }

    /**
     * 发布 body 为数组的下行消息。
     * <p>
     * 数组结构无处安放 message_id，改用信封 tid 回传上行 message_id，供车端关联本次请求。
     */
    public void publishDownlinkArray(String vehicleId, String messageType, Object body, String tid) {
        publishIovDownlink(vehicleId, messageType, toIovDownlinkPayload(vehicleId, messageType, body, tid));
    }

    private void publishIovDownlink(String vehicleId, String messageType, Map<String, Object> iovPayload) {
        RuntimeException lastException = null;
        for (int attempt = 1; attempt <= DOWNLINK_MAX_ATTEMPTS; attempt++) {
            try {
                triggerKafkaDownlinkPublisher.publish(vehicleId, messageType, iovPayload);
                return;
            } catch (RuntimeException e) {
                lastException = e;
                log.warn("publishDownlink,Kafka 下行消息发布失败准备重试,vehicleId={},messageType={},attempt={},Exception={}", vehicleId, messageType, attempt, e.getMessage(), e);
            }
        }
        throw lastException;
    }

    private Map<String, Object> toIovDownlinkPayload(String vehicleId, String messageType, Object body, String tid) {
        long now = System.currentTimeMillis();
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("vin", vehicleId);
        payload.put("eventId", 0);
        payload.put("timestamp", now);
        payload.put("source", "TRIGGER");
        payload.put("tid", StringUtils.hasText(tid) ? tid : UUID.randomUUID().toString());
        payload.put("serviceId", downlinkServiceId(messageType));
        payload.put("subFunc", downlinkSubFunc(messageType));
        try {
            payload.put("body", OBJECT_MAPPER.writeValueAsString(body));
        } catch (JsonProcessingException e) {
            throw new IllegalArgumentException("下行消息 body 序列化失败", e);
        }
        return payload;
    }

    private int downlinkServiceId(String messageType) {
        if ("config/push".equals(messageType) || "config/version_check".equals(messageType)) {
            return 4;
        }
        if ("event/ack".equals(messageType)) {
            return 5;
        }
        if ("upload/auth".equals(messageType) || "token/refresh".equals(messageType) || "upload/files".equals(messageType)) {
            return 6;
        }
        throw new IllegalArgumentException("未知 Trigger 下行消息类型: " + messageType);
    }

    private int downlinkSubFunc(String messageType) {
        if ("config/push".equals(messageType) || "upload/auth".equals(messageType)) {
            return 0;
        }
        if ("event/ack".equals(messageType)) {
            return 1;
        }
        if ("config/version_check".equals(messageType)) {
            return 2;
        }
        if ("token/refresh".equals(messageType)) {
            return 5;
        }
        if ("upload/files".equals(messageType)) {
            return 7;
        }
        throw new IllegalArgumentException("未知 Trigger 下行消息类型: " + messageType);
    }
}

package com.deepway.adc.data.collection.service.trigger;

import com.aliyun.openservices.log.Client;
import com.aliyun.openservices.log.common.LogContent;
import com.aliyun.openservices.log.common.LogItem;
import com.aliyun.openservices.log.common.QueriedLog;
import com.aliyun.openservices.log.exception.LogException;
import com.aliyun.openservices.log.request.GetLogsRequest;
import com.aliyun.openservices.log.response.GetLogsResponse;
import com.deepway.adc.data.collection.controller.admin.trigger.vo.TriggerVehicleOnlineEventRespVO;
import com.deepway.adc.data.collection.enums.trigger.TriggerVehicleOnlineStatus;
import com.deepway.adc.data.collection.framework.trigger.config.TriggerProperties;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.OBJECT_MAPPER;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.firstText;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.parseTime;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.toEpochMilli;
import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.toEpochSecond;

/**
 * 真实查询阿里云 SLS 中的车辆心跳在离线事件。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class TriggerVehicleSlsQueryService {

    private static final String EVENT_TYPE_ONLINE_CHANGED = "VEHICLE_ONLINE_CHANGED";

    private static final String EVENT_TYPE_OFFLINE_CHANGED = "VEHICLE_OFFLINE_CHANGED";

    /**
     * SLS search 语句不支持 in (...) 语法，需用 or 分组替代，否则报 parse search query error。
     */
    private static final String STATUS_CHANGED_FILTER = "(eventType = '" + EVENT_TYPE_ONLINE_CHANGED + "' or eventType = '" + EVENT_TYPE_OFFLINE_CHANGED + "')";

    private final TriggerProperties triggerProperties;

    public VehicleOnlineEventsQueryResult queryOnlineEvents(String vin,
                                                            LocalDateTime startTime,
                                                            LocalDateTime endTime,
                                                            Integer limit) {
        TriggerProperties.VehicleHeartbeatSls properties = triggerProperties.getVehicleHeartbeatSls();
        validateConfig(properties);
        LocalDateTime resolvedEndTime = endTime == null ? LocalDateTime.now() : endTime;
        LocalDateTime resolvedStartTime = startTime == null
                ? resolvedEndTime.minusHours(Math.max(properties.getDefaultQueryHours(), 1))
                : startTime;
        int line = limit == null || limit <= 0 ? properties.getDefaultLine() : limit;
        String query = buildStatusChangedQuery(vin);

        Client client = new Client(properties.getEndpoint(), properties.getAccessKeyId(), properties.getAccessKeySecret());
        try {
            GetLogsRequest request = new GetLogsRequest(properties.getProject(), properties.getLogstore(),
                    (int) toEpochSecond(resolvedStartTime), (int) toEpochSecond(resolvedEndTime),
                    "", query, 0, line, properties.isReverse());
            GetLogsResponse response = client.GetLogs(request);
            List<TriggerVehicleOnlineEventRespVO> events = response.GetLogs().stream()
                    .map(this::toEvent)
                    .toList();
            return new VehicleOnlineEventsQueryResult(properties.getProject(), properties.getLogstore(),
                    query, response.IsCompleted(), response.GetCount(), events);
        } catch (LogException e) {
            throw new IllegalStateException("查询阿里云 SLS 车辆在离线事件失败: " + e.GetErrorMessage(), e);
        } finally {
            client.shutdown();
        }
    }

    private String buildStatusChangedQuery(String vin) {
        return "vin = '" + escape(vin) + "' and " + STATUS_CHANGED_FILTER;
    }

    private TriggerVehicleOnlineEventRespVO toEvent(QueriedLog queriedLog) {
        LogItem logItem = queriedLog.GetLogItem();
        Map<String, String> fields = new LinkedHashMap<>();
        for (LogContent content : logItem.GetLogContents()) {
            fields.put(content.GetKey(), content.GetValue());
        }
        mergeContentFields(fields);
        return TriggerVehicleOnlineEventRespVO.builder()
                .eventType(resolveEventType(fields.get("eventType"),
                        firstText(fields.get("toStatus"), fields.get("onlineStatus"))))
                .eventTime(toMillis(fields.get("eventTime"), logItem.GetTime()))
                .lastHeartbeatTime(toMillis(firstText(fields.get("lastHeartbeatTime"), fields.get("heartbeatTime")), null))
                .source(fields.get("source"))
                .build();
    }

    /**
     * SLS logstore 将事件体整体存于 content 字段，需解析 JSON 合并进 fields（直接索引字段优先），
     * 否则 eventType/eventTime 等业务字段均为 null。
     */
    private void mergeContentFields(Map<String, String> fields) {
        String content = fields.get("content");
        if (!StringUtils.hasText(content)) {
            return;
        }
        try {
            JsonNode node = OBJECT_MAPPER.readTree(content);
            node.fields().forEachRemaining(entry -> {
                if (entry.getValue().isValueNode()) {
                    fields.putIfAbsent(entry.getKey(), entry.getValue().asText());
                }
            });
        } catch (JsonProcessingException e) {
            log.warn("mergeContentFields,content 不是合法 JSON,content={}", content);
        }
    }

    /**
     * 事件类型解析：优先按 eventType 判定上线/离线，缺失时按 toStatus 兜底。
     */
    private TriggerVehicleOnlineStatus resolveEventType(String eventType, String toStatus) {
        if (EVENT_TYPE_ONLINE_CHANGED.equals(eventType)) {
            return TriggerVehicleOnlineStatus.ONLINE;
        }
        if (EVENT_TYPE_OFFLINE_CHANGED.equals(eventType)) {
            return TriggerVehicleOnlineStatus.OFFLINE;
        }
        if (StringUtils.hasText(toStatus)) {
            return TriggerVehicleOnlineStatus.ONLINE.getCode().equalsIgnoreCase(toStatus)
                    ? TriggerVehicleOnlineStatus.ONLINE : TriggerVehicleOnlineStatus.OFFLINE;
        }
        return null;
    }

    private Long toMillis(String value, Integer fallbackSeconds) {
        if (StringUtils.hasText(value)) {
            return toEpochMilli(parseTime(null, value));
        }
        return fallbackSeconds == null ? null : fallbackSeconds * 1000L;
    }

    private void validateConfig(TriggerProperties.VehicleHeartbeatSls properties) {
        if (!properties.isEnabled()) {
            throw new IllegalStateException("未启用车辆心跳 SLS 查询，请配置 adc.sls.vehicle-heartbeat.enabled=true");
        }
        if (!StringUtils.hasText(properties.getEndpoint())
                || !StringUtils.hasText(properties.getAccessKeyId())
                || !StringUtils.hasText(properties.getAccessKeySecret())
                || !StringUtils.hasText(properties.getProject())
                || !StringUtils.hasText(properties.getLogstore())) {
            throw new IllegalStateException("车辆心跳 SLS 查询配置不完整，请检查 endpoint/accessKey/project/logstore");
        }
    }

    private String escape(String value) {
        return value == null ? "" : value.replace("\\\\", "\\\\\\\\").replace("'", "\\\\'");
    }

    @Data
    @AllArgsConstructor
    public static class VehicleOnlineEventsQueryResult {

        private String project;

        private String logstore;

        private String query;

        private Boolean completed;

        private Integer count;

        private List<TriggerVehicleOnlineEventRespVO> events;

    }
}

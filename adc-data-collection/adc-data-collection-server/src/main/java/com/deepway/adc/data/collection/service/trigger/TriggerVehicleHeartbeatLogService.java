package com.deepway.adc.data.collection.service.trigger;

import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerConfigDeliveryDO;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerVehicleHeartbeatDO;
import com.deepway.adc.data.collection.enums.trigger.TriggerVehicleOnlineStatus;
import com.deepway.adc.data.collection.mq.message.trigger.TriggerKafkaUpstreamMessage;
import com.fasterxml.jackson.core.JsonProcessingException;
import lombok.extern.slf4j.Slf4j;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.net.InetAddress;
import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.Map;

import static com.deepway.adc.data.collection.service.trigger.TriggerCommonUtils.OBJECT_MAPPER;

/**
 * 输出车辆心跳与在离线事件，供 SLS 通过独立日志文件采集。
 */
@Service
@Slf4j
public class TriggerVehicleHeartbeatLogService {

    private static final Logger VEHICLE_HEARTBEAT_STATUS_LOG = LoggerFactory.getLogger("VEHICLE_HEARTBEAT_STATUS_LOG");

    private static final String HEARTBEAT_RECEIVED = "HEARTBEAT_RECEIVED";
    private static final String VEHICLE_ONLINE_CHANGED = "VEHICLE_ONLINE_CHANGED";
    private static final String VEHICLE_OFFLINE_CHANGED = "VEHICLE_OFFLINE_CHANGED";
    private static final String OFFLINE_TASK_SKIP = "OFFLINE_TASK_SKIP";

    private final String serverInstance = resolveServerInstance();

    public void logHeartbeatReceived(TriggerKafkaUpstreamMessage message,
                                     TriggerVehicleHeartbeatDO heartbeat,
                                     LocalDateTime heartbeatTime) {
        Map<String, Object> event = baseEvent(HEARTBEAT_RECEIVED, heartbeat, heartbeatTime, "trigger-heartbeat");
        event.put("heartbeatTime", heartbeatTime);
        event.put("messageId", message.getId());
        event.put("traceId", message.getTraceId());
        event.put("onlineStatus", codeOf(heartbeat.getOnlineStatus()));
        event.put("activeConfigId", heartbeat.getActiveConfigId());
        event.put("activeConfigVersion", heartbeat.getActiveConfigVersion());
        event.put("previousConfigId", heartbeat.getPreviousConfigId());
        event.put("previousConfigVersion", heartbeat.getPreviousConfigVersion());
        event.put("softwareVersions", heartbeat.getSoftwareVersions());
        write(event);
    }

    public void logOnlineChanged(TriggerVehicleHeartbeatDO heartbeat, LocalDateTime heartbeatTime) {
        Map<String, Object> event = baseEvent(VEHICLE_ONLINE_CHANGED, heartbeat, heartbeatTime, "trigger-heartbeat");
        event.put("fromStatus", TriggerVehicleOnlineStatus.OFFLINE.getCode());
        event.put("toStatus", TriggerVehicleOnlineStatus.ONLINE.getCode());
        event.put("heartbeatTime", heartbeatTime);
        event.put("lastHeartbeatTime", heartbeat.getLastHeartbeatTime());
        write(event);
    }

    public void logOfflineChanged(TriggerVehicleHeartbeatDO heartbeat,
                                  LocalDateTime eventTime,
                                  long offlineThresholdSeconds) {
        Map<String, Object> event = baseEvent(VEHICLE_OFFLINE_CHANGED, heartbeat, eventTime, "heartbeat-offline-scan");
        event.put("fromStatus", TriggerVehicleOnlineStatus.ONLINE.getCode());
        event.put("toStatus", TriggerVehicleOnlineStatus.OFFLINE.getCode());
        event.put("lastHeartbeatTime", heartbeat.getLastHeartbeatTime());
        event.put("offlineThresholdSeconds", offlineThresholdSeconds);
        write(event);
    }

    public void logOfflineTaskSkip(TriggerConfigDeliveryDO delivery, TriggerVehicleHeartbeatDO heartbeat) {
        Map<String, Object> event = baseEvent(OFFLINE_TASK_SKIP, heartbeat, LocalDateTime.now(), "trigger-config-delivery");
        event.put("vin", heartbeat == null ? delivery.getVehicleId() : heartbeat.getVin());
        event.put("vehicleId", delivery.getVehicleId());
        event.put("vehicleType", delivery.getVehicleType());
        event.put("releaseBatch", delivery.getReleaseBatch());
        event.put("phase", delivery.getReleasePhase() == null ? null : delivery.getReleasePhase().getCode());
        event.put("deliveryId", delivery.getDeliveryId());
        event.put("configId", delivery.getConfigId());
        event.put("version", delivery.getVersion());
        event.put("deliveryStatus", delivery.getDeliveryStatus() == null ? null : delivery.getDeliveryStatus().getCode());
        event.put("lastHeartbeatTime", heartbeat == null ? null : heartbeat.getLastHeartbeatTime());
        event.put("onlineStatus", heartbeat == null ? null : codeOf(heartbeat.getOnlineStatus()));
        event.put("reason", "vehicle_offline");
        write(event);
    }

    private Map<String, Object> baseEvent(String eventType,
                                          TriggerVehicleHeartbeatDO heartbeat,
                                          LocalDateTime eventTime,
                                          String source) {
        Map<String, Object> event = new LinkedHashMap<>();
        event.put("eventType", eventType);
        event.put("eventTime", eventTime);
        event.put("source", source);
        event.put("serverInstance", serverInstance);
        event.put("vin", heartbeat == null ? null : heartbeat.getVin());
        event.put("vehicleId", heartbeat == null ? null : heartbeat.getVehicleId());
        event.put("vehicleType", heartbeat == null ? null : heartbeat.getVehicleType());
        return event;
    }

    private void write(Map<String, Object> event) {
        try {
            VEHICLE_HEARTBEAT_STATUS_LOG.info(OBJECT_MAPPER.writeValueAsString(event));
        } catch (JsonProcessingException e) {
            log.warn("writeVehicleHeartbeatStatusLog,序列化车辆心跳状态日志失败,eventType={},vin={}",
                    event.get("eventType"), event.get("vin"), e);
        }
    }

    private String codeOf(TriggerVehicleOnlineStatus status) {
        return status == null ? null : status.getCode();
    }

    private String resolveServerInstance() {
        try {
            return InetAddress.getLocalHost().getHostName();
        } catch (Exception ignored) {
            return "unknown";
        }
    }
}

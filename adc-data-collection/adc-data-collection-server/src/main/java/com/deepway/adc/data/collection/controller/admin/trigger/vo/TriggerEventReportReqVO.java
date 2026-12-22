package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

import java.util.List;
import java.util.Map;

@Data
public class TriggerEventReportReqVO {

    @NotBlank
    private String eventId;

    private List<String> refEventIds;

    @NotBlank
    private String vehicleId;

    @NotBlank
    private String triggerId;

    private String triggerName;

    @NotNull
    private Long triggerTime;

    private String configId;

    // 兼容老版本（Integer）和新版本（String）的 configVersion，不再加 @NotNull
    private String configVersion;

    /**
     * 触发该事件的规则版本。
     */
    private Integer triggerVersion;

    /**
     * 车端上报的车辆编号（body.vehicle_id），如 E2521_2287。
     * 与 Kafka 消息外层 vin（底盘号）不同，该字段为业务车号。
     */
    private String reportedVehicleId;

    private String priority;

    private String sceneDesc;

    private Map<String, Object> vehicleState;

    @NotEmpty
    private List<Map<String, Object>> files;

    /**
     * 上行消息 message_id（来自 header.message_id），用于 ack 下行时原样回传。
     * 非 API 字段，仅 Kafka 消费链路内部填充。
     */
    private String upstreamMessageId;
}

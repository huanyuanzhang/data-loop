package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import com.deepway.adc.data.collection.enums.trigger.TriggerVehicleOnlineStatus;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Schema(description = "管理后台 - Trigger 车辆在线/离线切换记录 Response VO")
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class TriggerVehicleOnlineEventRespVO {

    @Schema(description = "事件类型：online-上线，offline-离线", example = "online")
    private TriggerVehicleOnlineStatus eventType;

    @Schema(description = "事件时间")
    private Long eventTime;

    @Schema(description = "最后心跳时间")
    private Long lastHeartbeatTime;

    @Schema(description = "来源")
    private String source;

}
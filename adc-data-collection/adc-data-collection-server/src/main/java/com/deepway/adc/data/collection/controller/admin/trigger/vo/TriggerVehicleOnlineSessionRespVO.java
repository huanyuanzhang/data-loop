package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Schema(description = "管理后台 - Trigger 车辆在线会话记录 Response VO")
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class TriggerVehicleOnlineSessionRespVO {

    @Schema(description = "VIN")
    private String vin;

    @Schema(description = "车辆ID")
    private String vehicleId;

    @Schema(description = "日期", example = "2026-08-12")
    private String date;

    @Schema(description = "上线时间（毫秒时间戳），未取到上线事件时为空")
    private Long onlineTime;

    @Schema(description = "下线时间（毫秒时间戳），仍在线时为空")
    private Long offlineTime;

    @Schema(description = "在线时长（毫秒），仍在线时为空")
    private Long onlineDuration;

}

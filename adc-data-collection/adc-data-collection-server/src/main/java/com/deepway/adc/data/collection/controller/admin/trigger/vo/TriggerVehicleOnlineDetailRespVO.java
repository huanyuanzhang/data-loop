package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

@Schema(description = "管理后台 - Trigger 车辆在线详情 Response VO")
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class TriggerVehicleOnlineDetailRespVO {

    @Schema(description = "VIN")
    private String vin;

    @Schema(description = "车辆ID")
    private String vehicleId;

    @Schema(description = "车型")
    private String vehicleType;

    @Schema(description = "在线状态：online/offline")
    private String onlineStatus;

    @Schema(description = "最后心跳时间")
    private Long lastHeartbeatTime;

    @Schema(description = "在线历史记录（按上线会话归并，时间倒序）")
    private List<TriggerVehicleOnlineSessionRespVO> records;

}

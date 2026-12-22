package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

@Schema(description = "管理后台 - Trigger 车辆统计 Response VO")
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class TriggerVehicleStatsRespVO {

    @Schema(description = "总车辆数：当前纳入 Trigger 管理的车辆")
    private Long totalCount;

    @Schema(description = "在线车辆数")
    private Long onlineCount;

    @Schema(description = "离线车辆数")
    private Long offlineCount;

    @Schema(description = "异常车辆数：存在失败/暂停/超时下发的车辆")
    private Long abnormalCount;

}

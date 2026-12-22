package com.deepway.adc.data.collection.enums.trigger;

import com.baomidou.mybatisplus.annotation.EnumValue;
import com.fasterxml.jackson.annotation.JsonValue;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * Trigger 车辆在线状态枚举
 */
@Getter
@AllArgsConstructor
@Schema(description = "Trigger 车辆在线状态枚举")
public enum TriggerVehicleOnlineStatus {

    ONLINE("online", "在线"),
    OFFLINE("offline", "离线");

    @EnumValue
    @JsonValue
    private final String code;

    private final String desc;

}
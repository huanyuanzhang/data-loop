package com.deepway.adc.data.collection.enums.trigger;

import com.baomidou.mybatisplus.annotation.EnumValue;
import com.fasterxml.jackson.annotation.JsonValue;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * Trigger 优先级枚举
 */
@Getter
@AllArgsConstructor
@Schema(description = "优先级枚举")
public enum TriggerPriority {

    CRITICAL("critical", "紧急"),
    HIGH("high", "高"),
    MEDIUM("medium", "中"),
    LOW("low", "低");

    @EnumValue
    @JsonValue
    private final String code;

    private final String desc;

}

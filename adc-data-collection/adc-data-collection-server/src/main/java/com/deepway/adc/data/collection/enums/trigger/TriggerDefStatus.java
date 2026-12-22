package com.deepway.adc.data.collection.enums.trigger;

import com.baomidou.mybatisplus.annotation.EnumValue;
import com.fasterxml.jackson.annotation.JsonValue;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * Trigger 定义状态枚举
 */
@Getter
@AllArgsConstructor
@Schema(description = "Trigger定义状态枚举")
public enum TriggerDefStatus {

    DRAFT("draft", "草稿"),
    ACTIVE("active", "启用"),
    DEPRECATED("deprecated", "已废弃");

    @EnumValue
    @JsonValue
    private final String code;

    private final String desc;

}

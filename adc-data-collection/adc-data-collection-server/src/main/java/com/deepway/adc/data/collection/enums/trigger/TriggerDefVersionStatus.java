package com.deepway.adc.data.collection.enums.trigger;

import com.baomidou.mybatisplus.annotation.EnumValue;
import com.fasterxml.jackson.annotation.JsonValue;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * Trigger 规则版本状态枚举
 */
@Getter
@AllArgsConstructor
@Schema(description = "Trigger规则版本状态枚举")
public enum TriggerDefVersionStatus {

    DRAFT("draft", "草稿"),
    EFFECTIVE("effective", "生效");

    @EnumValue
    @JsonValue
    private final String code;

    private final String desc;

}

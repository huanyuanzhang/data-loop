package com.deepway.adc.data.collection.enums.trigger;

import com.baomidou.mybatisplus.annotation.EnumValue;
import com.fasterxml.jackson.annotation.JsonValue;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * Trigger 配置状态枚举
 */
@Getter
@AllArgsConstructor
@Schema(description = "Trigger配置状态枚举")
public enum TriggerConfigStatus {

    DRAFT("draft", "草稿"),
    ACTIVE("active", "生效"),
    ARCHIVED("archived", "已归档");

    @EnumValue
    @JsonValue
    private final String code;

    private final String desc;

}

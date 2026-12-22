package com.deepway.adc.data.collection.enums.trigger;

import com.baomidou.mybatisplus.annotation.EnumValue;
import com.fasterxml.jackson.annotation.JsonValue;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * Trigger 配置版本状态枚举
 */
@Getter
@AllArgsConstructor
@Schema(description = "Trigger配置版本状态枚举")
public enum TriggerConfigVersionStatus {

    DRAFT("draft", "草稿"),
    ACTIVE("active", "生效"),
    RELEASED("released", "已发布"),
    ROLLING_BACK("rolling_back", "回滚中"),
    ARCHIVED("archived", "已归档");

    @EnumValue
    @JsonValue
    private final String code;

    private final String desc;

}

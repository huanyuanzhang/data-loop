package com.deepway.adc.data.collection.enums.trigger;

import com.baomidou.mybatisplus.annotation.EnumValue;
import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonValue;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 上传规则引擎单条规则对全局默认配置的覆盖模式。
 */
@Getter
@AllArgsConstructor
@Schema(description = "规则覆盖模式：跟随全局或自定义")
public enum UploadRuleOverrideMode {

    GLOBAL("global", "跟随全局"),
    CUSTOM("custom", "自定义");

    @EnumValue
    @JsonValue
    private final String code;

    private final String desc;

    @JsonCreator
    public static UploadRuleOverrideMode fromCode(String value) {
        for (UploadRuleOverrideMode mode : values()) {
            if (mode.code.equals(value) || mode.name().equals(value)) {
                return mode;
            }
        }
        throw new IllegalArgumentException("unsupported upload rule override mode: " + value);
    }
}

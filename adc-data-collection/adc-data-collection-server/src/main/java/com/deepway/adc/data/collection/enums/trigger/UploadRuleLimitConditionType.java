package com.deepway.adc.data.collection.enums.trigger;

import com.baomidou.mybatisplus.annotation.EnumValue;
import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonValue;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 上传规则引擎的上传限制条件类型。
 */
@Getter
@AllArgsConstructor
@Schema(description = "上传限制条件类型")
public enum UploadRuleLimitConditionType {

    COUNT("count", "次数"),
    SIZE("size", "大小");

    @EnumValue
    @JsonValue
    private final String code;

    private final String desc;

    @JsonCreator
    public static UploadRuleLimitConditionType fromCode(String value) {
        for (UploadRuleLimitConditionType type : values()) {
            if (type.code.equals(value) || type.name().equals(value)) {
                return type;
            }
        }
        throw new IllegalArgumentException("unsupported upload rule limit condition type: " + value);
    }
}

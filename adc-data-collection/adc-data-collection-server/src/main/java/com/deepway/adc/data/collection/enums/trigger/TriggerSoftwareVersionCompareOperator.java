package com.deepway.adc.data.collection.enums.trigger;

import com.baomidou.mybatisplus.annotation.EnumValue;
import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonValue;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * Trigger 配置的软件版本比较符。
 */
@Getter
@AllArgsConstructor
@Schema(description = "Trigger 配置软件版本比较符")
public enum TriggerSoftwareVersionCompareOperator {

    GREATER_THAN(">", "大于"),
    GREATER_THAN_OR_EQUAL(">=", "大于等于"),
    LESS_THAN("<", "小于"),
    LESS_THAN_OR_EQUAL("<=", "小于等于"),
    EQUAL("=", "等于");

    @EnumValue
    @JsonValue
    private final String code;

    private final String desc;

    @JsonCreator
    public static TriggerSoftwareVersionCompareOperator fromCode(String value) {
        for (TriggerSoftwareVersionCompareOperator operator : values()) {
            if (operator.code.equals(value) || operator.name().equals(value)) {
                return operator;
            }
        }
        throw new IllegalArgumentException("unsupported software version compare operator: " + value);
    }

    public boolean matches(int compareResult) {
        return switch (this) {
            case GREATER_THAN -> compareResult > 0;
            case GREATER_THAN_OR_EQUAL -> compareResult >= 0;
            case LESS_THAN -> compareResult < 0;
            case LESS_THAN_OR_EQUAL -> compareResult <= 0;
            case EQUAL -> compareResult == 0;
        };
    }
}

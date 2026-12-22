package com.deepway.adc.data.collection.enums.trigger;

import com.baomidou.mybatisplus.annotation.EnumValue;
import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonValue;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 上传规则引擎同一条限制内多个条件的组合逻辑。
 */
@Getter
@AllArgsConstructor
@Schema(description = "上传限制条件组合逻辑")
public enum UploadRuleLimitLogic {

    AND("and", "且"),
    OR("or", "或");

    @EnumValue
    @JsonValue
    private final String code;

    private final String desc;

    @JsonCreator
    public static UploadRuleLimitLogic fromCode(String value) {
        for (UploadRuleLimitLogic logic : values()) {
            if (logic.code.equals(value) || logic.name().equals(value)) {
                return logic;
            }
        }
        throw new IllegalArgumentException("unsupported upload rule limit logic: " + value);
    }
}

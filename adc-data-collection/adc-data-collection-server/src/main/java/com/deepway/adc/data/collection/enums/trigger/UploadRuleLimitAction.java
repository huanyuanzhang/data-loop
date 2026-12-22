package com.deepway.adc.data.collection.enums.trigger;

import com.baomidou.mybatisplus.annotation.EnumValue;
import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonValue;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * 上传规则引擎的上传限制超限处理方式。
 */
@Getter
@AllArgsConstructor
@Schema(description = "上传限制超限处理方式")
public enum UploadRuleLimitAction {

    REJECT("reject", "跳过回传"),
    DEGRADE("degrade", "降级为必要文件");

    @EnumValue
    @JsonValue
    private final String code;

    private final String desc;

    @JsonCreator
    public static UploadRuleLimitAction fromCode(String value) {
        for (UploadRuleLimitAction action : values()) {
            if (action.code.equals(value) || action.name().equals(value)) {
                return action;
            }
        }
        throw new IllegalArgumentException("unsupported upload rule limit action: " + value);
    }
}

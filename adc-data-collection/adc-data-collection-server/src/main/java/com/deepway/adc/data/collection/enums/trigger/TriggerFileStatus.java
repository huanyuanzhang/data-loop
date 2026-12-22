package com.deepway.adc.data.collection.enums.trigger;

import com.baomidou.mybatisplus.annotation.EnumValue;
import com.fasterxml.jackson.annotation.JsonValue;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * Trigger 上传文件状态枚举
 */
@Getter
@AllArgsConstructor
@Schema(description = "上传文件状态枚举")
public enum TriggerFileStatus {

    PENDING("pending", "待上传"),
    COMPLETED("completed", "上传完成"),
    FAILED("failed", "上传失败"),
    SKIPPED("skipped", "已跳过");

    @EnumValue
    @JsonValue
    private final String code;

    private final String desc;

}

package com.deepway.adc.data.collection.enums.trigger;

import com.baomidou.mybatisplus.annotation.EnumValue;
import com.fasterxml.jackson.annotation.JsonValue;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * Trigger 上传任务状态枚举
 */
@Getter
@AllArgsConstructor
@Schema(description = "上传任务状态枚举")
public enum TriggerTaskStatus {

    PENDING("pending", "待处理"),
    AUTHORIZED("authorized", "已授权"),
    UPLOADING("uploading", "上传中"),
    COMPLETED("completed", "已完成"),
    FAILED("failed", "失败"),
    EXPIRED("expired", "已过期"),
    MERGED("merged", "合并完成");

    @EnumValue
    @JsonValue
    private final String code;

    private final String desc;

}

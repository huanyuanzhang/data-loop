package com.deepway.adc.data.collection.enums.trigger;

import com.fasterxml.jackson.annotation.JsonValue;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * Trigger 事件操作历史级别枚举。
 * <p>
 * 按历史记录文案语义分级：正常流程 info，成功结果 success，
 * 需关注的异常但不致命 warning，失败 error。
 */
@Getter
@AllArgsConstructor
@Schema(description = "事件历史级别枚举")
public enum TriggerHistoryLevel {

    INFO("info", "信息"),
    SUCCESS("success", "成功"),
    WARNING("warning", "警告"),
    ERROR("error", "错误");

    @JsonValue
    private final String code;

    private final String desc;

}

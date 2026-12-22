package com.deepway.adc.data.collection.enums.trigger;

import com.baomidou.mybatisplus.annotation.EnumValue;
import com.fasterxml.jackson.annotation.JsonValue;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Getter;

/**
 * Trigger 事件状态枚举
 */
@Getter
@AllArgsConstructor
@Schema(description = "事件状态枚举")
public enum TriggerEventStatus {

    PENDING("pending", "待处理"),
    ACCEPTED("accepted", "已接受"),
    DUPLICATED("duplicated", "重复事件"),
    UPLOADING("uploading", "上传中"),
    COMPLETED("completed", "已完成"),
    MERGED("merged", "合并完成"),
    FAILED("failed", "失败"),
    TIMEOUT("timeout", "超时"),
    REJECTED_UPLOAD("rejected_upload", "跳过上传");

    @EnumValue
    @JsonValue
    private final String code;

    private final String desc;

}

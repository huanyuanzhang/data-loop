package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

@Data
@Schema(description = "管理后台 - Trigger 配置发布批次暂停 Request VO")
public class TriggerReleasePauseReqVO {

    @Schema(description = "暂停原因", example = "人工暂停发布")
    private String reason;
}

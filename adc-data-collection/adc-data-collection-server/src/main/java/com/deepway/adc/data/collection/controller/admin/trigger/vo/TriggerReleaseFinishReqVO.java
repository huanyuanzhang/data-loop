package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

@Data
@Schema(description = "管理后台 - Trigger 配置发布批次结束 Request VO")
public class TriggerReleaseFinishReqVO {

    @Schema(description = "结束原因", example = "人工结束发布")
    private String reason;
}

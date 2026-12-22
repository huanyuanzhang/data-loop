package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import lombok.Data;

@Data
@Schema(description = "批量重发 Token 请求")
public class TriggerRefreshTokenReqVO {

    @NotBlank(message = "taskIds 不能为空")
    @Schema(description = "任务ID，多个以逗号分隔", example = "task-xxx,task-yyy")
    private String taskIds;

}

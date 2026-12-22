package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import lombok.Data;

import java.util.Map;

@Data
@Schema(description = "按事件维度批量重新上传请求")
public class TriggerRefreshTokenByEventReqVO {

    @NotBlank(message = "eventIds 不能为空")
    @Schema(description = "事件ID，多个以逗号分隔", example = "event-xxx,event-yyy")
    private String eventIds;

    private String uploadPriority;

    private Map<String, Object> uploadStrategy;

    private Map<String, Object> stsMeta;

}

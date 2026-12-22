package com.deepway.adc.data.management.controller.admin.bos.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotEmpty;
import lombok.Data;

import java.util.List;

/**
 * BOS 事件通知 HTTP 请求体
 */
@Schema(description = "BOS 事件通知请求")
@Data
public class BosEventNotificationReqVO {

    @Schema(description = "事件列表")
    @NotEmpty(message = "事件列表不能为空")
    @Valid
    private List<BosEventVO> events;

}

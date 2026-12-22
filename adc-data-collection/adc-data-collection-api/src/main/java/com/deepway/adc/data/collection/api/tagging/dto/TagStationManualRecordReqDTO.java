package com.deepway.adc.data.collection.api.tagging.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

/**
 * 打标台手工补录 Request DTO。显式指定起止毫秒，录入方式记为手工补录。
 */
@Schema(description = "打标台 - 手工补录 Request DTO")
@Data
public class TagStationManualRecordReqDTO {

    @Schema(description = "会话令牌", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotBlank(message = "会话令牌不能为空")
    private String stationToken;

    @Schema(description = "计划明细按钮ID", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotNull(message = "按钮ID不能为空")
    private Long planItemId;

    @Schema(description = "生效开始毫秒", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotNull(message = "开始时间不能为空")
    private Long startTime;

    @Schema(description = "生效结束毫秒，左闭右开", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotNull(message = "结束时间不能为空")
    private Long endTime;

    @Schema(description = "客户端请求ID，离线重放幂等键")
    private String clientRequestId;
}

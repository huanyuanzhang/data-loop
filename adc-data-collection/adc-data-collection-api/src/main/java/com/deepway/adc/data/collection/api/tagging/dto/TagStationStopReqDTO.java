package com.deepway.adc.data.collection.api.tagging.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

/**
 * 打标台停止打点 Request DTO。停止即结算一条实时记录，结束时刻由服务端盖章。
 */
@Schema(description = "打标台 - 停止打点 Request DTO")
@Data
public class TagStationStopReqDTO {

    @Schema(description = "会话令牌", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotBlank(message = "会话令牌不能为空")
    private String stationToken;

    @Schema(description = "计划明细按钮ID", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotNull(message = "按钮ID不能为空")
    private Long planItemId;

    @Schema(description = "客户端请求ID，离线重放幂等键")
    private String clientRequestId;

    @Schema(description = "客户端本地结束毫秒，仅记入 client_ext")
    private Long clientEndMillis;

    @Schema(description = "客户端与服务端时钟偏移毫秒，仅记入 client_ext")
    private Long clockOffsetMillis;
}

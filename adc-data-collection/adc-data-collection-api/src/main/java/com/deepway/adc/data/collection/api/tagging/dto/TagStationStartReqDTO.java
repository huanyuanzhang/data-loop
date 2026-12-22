package com.deepway.adc.data.collection.api.tagging.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

/**
 * 打标台开始打点 Request DTO。实时打点的开始时刻由服务端盖章。
 */
@Schema(description = "打标台 - 开始打点 Request DTO")
@Data
public class TagStationStartReqDTO {

    @Schema(description = "会话令牌", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotBlank(message = "会话令牌不能为空")
    private String stationToken;

    @Schema(description = "计划明细按钮ID", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotNull(message = "按钮ID不能为空")
    private Long planItemId;

    @Schema(description = "客户端本地开始毫秒，仅记入 client_ext 用于偏差监控")
    private Long clientStartMillis;
}

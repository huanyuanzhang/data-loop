package com.deepway.adc.data.collection.api.tagging.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

/**
 * 打标台删除记录 Request DTO。删除为逻辑删除，记录从打标台列表与管理端记录页一并消失。
 */
@Schema(description = "打标台 - 删除记录 Request DTO")
@Data
public class TagStationDeleteRecordReqDTO {

    @Schema(description = "会话令牌", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotBlank(message = "会话令牌不能为空")
    private String stationToken;

    @Schema(description = "记录ID，必须属于当前会话打开的作业", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotNull(message = "记录ID不能为空")
    private Long recordId;

    @Schema(description = "客户端请求ID，离线重放幂等键")
    private String clientRequestId;
}

package com.deepway.adc.data.collection.api.tagging.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

/**
 * 打标台服务端时钟 Response DTO。前端用它校准本地时钟偏移，打点时间一律以服务端为准。
 */
@Schema(description = "打标台 - 服务端时钟 Response DTO")
@Data
public class TagStationClockRespDTO {

    @Schema(description = "服务端当前毫秒时间戳")
    private Long serverTime;
}

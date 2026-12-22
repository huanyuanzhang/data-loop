package com.deepway.adc.data.collection.api.tagging.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

/**
 * 打标台开始打点 Response DTO。
 */
@Schema(description = "打标台 - 开始打点 Response DTO")
@Data
public class TagStationStartRespDTO {

    @Schema(description = "计划明细按钮ID")
    private Long planItemId;

    @Schema(description = "服务端盖章的开始毫秒，停止打点时作为记录 start_time")
    private Long startMillis;
}

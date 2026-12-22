package com.deepway.adc.data.collection.controller.admin.tagging.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

/**
 * CLIP 台账状态计数 Response VO，供台账页顶部四个状态角标。
 */
@Schema(description = "管理后台 - CLIP 台账状态计数 Response VO")
@Data
public class TagClipStatusCountRespVO {

    @Schema(description = "待匹配数量")
    private Long pendingCount;

    @Schema(description = "已匹配有结果数量")
    private Long matchedCount;

    @Schema(description = "已匹配无命中数量")
    private Long noHitCount;

    @Schema(description = "匹配失败数量")
    private Long failedCount;
}

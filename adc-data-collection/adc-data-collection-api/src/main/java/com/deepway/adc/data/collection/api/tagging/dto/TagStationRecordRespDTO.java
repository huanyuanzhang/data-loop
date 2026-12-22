package com.deepway.adc.data.collection.api.tagging.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

/**
 * 打标台记录 Response DTO。停止打点、手工补录、记录列表共用。
 */
@Schema(description = "打标台 - 记录 Response DTO")
@Data
public class TagStationRecordRespDTO {

    @Schema(description = "记录ID；幂等命中重放时为空")
    private Long recordId;

    @Schema(description = "计划明细按钮ID")
    private Long planItemId;

    @Schema(description = "标签定义编码")
    private String tagCode;

    @Schema(description = "标签定义名称")
    private String tagName;

    @Schema(description = "标签值")
    private String tagValue;

    @Schema(description = "生效开始毫秒")
    private Long startTime;

    @Schema(description = "生效结束毫秒")
    private Long endTime;

    @Schema(description = "时长毫秒数")
    private Long durationMs;

    @Schema(description = "记录状态：1待筛选，2已筛选，3已作废")
    private Integer recordStatus;

    @Schema(description = "录入方式：1实时打点，2手工补录")
    private Integer inputMode;

    @Schema(description = "是否为幂等命中的重放请求，true 表示未新建记录")
    private Boolean duplicate;
}

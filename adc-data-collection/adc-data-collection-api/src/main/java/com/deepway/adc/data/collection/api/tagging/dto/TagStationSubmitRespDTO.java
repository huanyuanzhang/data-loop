package com.deepway.adc.data.collection.api.tagging.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;

/**
 * 打标台提交作业 Response DTO。
 */
@Schema(description = "打标台 - 提交作业 Response DTO")
@Data
public class TagStationSubmitRespDTO {

    @Schema(description = "作业ID")
    private Long taskId;

    @Schema(description = "提交时仍未结束、被废弃的打点数")
    private Integer discardedCount;

    @Schema(description = "被废弃打点对应的计划明细ID列表，供前端提醒用户哪些按钮忘关")
    private List<Long> discardedPlanItemIds;

    @Schema(description = "作业最终未作废记录数")
    private Integer recordCount;

    @Schema(description = "作业状态：2已提交")
    private Integer taskStatus;
}

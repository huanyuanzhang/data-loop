package com.deepway.adc.data.collection.service.dto.tagging;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

/** 批量任务进度，计数在每一批全部结束后更新，不执行全量 COUNT。 */
@Data
public class TagClipBatchMatchRespDTO {

    private String taskId;
    @Schema(description = "任务状态：1排队，2执行中，3完成，4失败，5中断；完成不代表每条都成功")
    private Integer taskStatus;
    private Long upperId;
    private Long lastId;
    private long processedCount;
    private long matchedCount;
    private long noHitCount;
    private long failedCount;
    private long createTime;
    private long updateTime;
    private String errorMessage;
}

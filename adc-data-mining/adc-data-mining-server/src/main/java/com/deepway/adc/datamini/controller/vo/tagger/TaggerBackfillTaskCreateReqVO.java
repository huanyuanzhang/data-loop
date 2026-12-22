package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

/**
 * 补扫作业创建请求（BACKFILL / RETAG / RETRY，D-04 / D-06）。
 * <p>
 * target_version 不由前端指定，一律取创建时点当前 ACTIVE（保证与 §6 发起防线一致，落库后不可修改）。
 */
@Data
@Schema(description = "补扫作业创建请求")
public class TaggerBackfillTaskCreateReqVO {

    @Schema(description = "目标 tagger ID（必传）", example = "1")
    private Long taggerId;

    @Schema(description = "作业类型：BACKFILL / RETAG / RETRY（必传）", example = "BACKFILL")
    private String taskType;

    @Schema(description = "触发模式：MANUAL / SCHEDULED / EVENT", example = "MANUAL")
    private String triggerMode;

    @Schema(description = "单页发起 clip 数（NULL 取系统默认）", example = "100")
    private Integer batchSize;

    @Schema(description = "分批节奏子预算（D-08 限速，可空）", example = "50")
    private Integer rateLimit;

    @Schema(description = "回调超时阈值秒（NULL 取系统默认）", example = "300")
    private Integer dispatchTimeoutSec;
}

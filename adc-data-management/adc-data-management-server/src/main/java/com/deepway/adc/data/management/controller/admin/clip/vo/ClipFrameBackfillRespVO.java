package com.deepway.adc.data.management.controller.admin.clip.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

/**
 * CLIP 帧索引历史刷数回执。
 *
 * <p>接口是「提交即返回」：全量刷数按单条约 0.5s 估算要跑很久，不可能挂在 HTTP 请求上，
 * 因此这里只回「有没有起起来、这次要刷多少条」，逐条结果与最终汇总看服务日志（关键字 clip-frame-backfill）。</p>
 */
@Schema(description = "管理后台 - CLIP 帧索引历史刷数 Response VO")
@Data
public class ClipFrameBackfillRespVO {

    @Schema(description = "任务是否已启动；false 表示已有一个刷数任务在跑，本次未启动", example = "true")
    private Boolean started;

    @Schema(description = "dm_clip 里 process_status = STANDARDIZED 的总条数，即全量刷数的规模", example = "12345")
    private Long totalCount;

    @Schema(description = "本次实际处理上限，null 表示全量", example = "20")
    private Integer limit;

    @Schema(description = "本次实际使用的并发线程数", example = "4")
    private Integer concurrency;

    @Schema(description = "回执说明", example = "刷数任务已启动")
    private String message;

}

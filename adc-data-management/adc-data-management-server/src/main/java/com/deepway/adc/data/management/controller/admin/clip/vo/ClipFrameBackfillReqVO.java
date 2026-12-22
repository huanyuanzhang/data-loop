package com.deepway.adc.data.management.controller.admin.clip.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import lombok.Data;

/**
 * CLIP 帧索引历史刷数入参。
 *
 * <p>两个字段都可空：不传就是「全量 + 默认并发」，先小批量试跑再放全量是推荐用法。</p>
 */
@Schema(description = "管理后台 - CLIP 帧索引历史刷数 Request VO")
@Data
public class ClipFrameBackfillReqVO {

    @Schema(description = "本次最多处理多少条已标准化的 CLIP，按 dm_clip.id 升序取；不传表示全量刷完", example = "20")
    @Min(value = 1, message = "limit 必须大于 0")
    private Integer limit;

    @Schema(description = "并发线程数，单条主要耗在下载 index.json（约 3.6MB）上；不传默认 4，上限 16", example = "4")
    @Min(value = 1, message = "concurrency 必须大于 0")
    @Max(value = 16, message = "concurrency 不能超过 16")
    private Integer concurrency;

}

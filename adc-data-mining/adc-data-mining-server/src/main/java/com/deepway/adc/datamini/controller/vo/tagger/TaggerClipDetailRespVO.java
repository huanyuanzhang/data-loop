package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;

/**
 * Clip 详情（G5）
 */
@Data
@Schema(description = "Clip 打标详情响应")
public class TaggerClipDetailRespVO {

    @Schema(description = "Clip 打标概览（逐 tagger 覆盖视图）")
    private TaggerClipOverviewRespVO clip;

    @Schema(description = "执行历史（append-only 真相，时间倒序）")
    private List<TaggerClipTagHistoryRespVO> history;

    @Schema(description = "执行历史总数", example = "10")
    private long historyTotal;
}

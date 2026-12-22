package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;

/**
 * Clip 分页 + 逐 tagger 覆盖状态（G3）
 */
@Data
@Schema(description = "Clip 分页响应")
public class TaggerClipPageResponse {

    @Schema(description = "符合条件的总记录数", example = "100")
    private long total;

    @Schema(description = "当前页 Clip 概览列表")
    private List<TaggerClipOverviewRespVO> rows;
}

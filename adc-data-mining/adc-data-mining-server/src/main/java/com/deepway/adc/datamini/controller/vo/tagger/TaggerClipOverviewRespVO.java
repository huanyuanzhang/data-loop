package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.Instant;
import java.util.List;

/**
 * 单 clip 打标概览
 */
@Data
@Schema(description = "Clip 打标概览")
public class TaggerClipOverviewRespVO {

    @Schema(description = "Clip 业务编号", example = "C20250115001")
    private String clipNo;

    @Schema(description = "Clip 来源类型", example = "ADC")
    private String sourceType;

    @Schema(description = "Clip 创建时间")
    private Instant createTime;

    @Schema(description = "逐 tagger 覆盖视图")
    private List<TaggerClipStatusViewRespVO> statuses;
}

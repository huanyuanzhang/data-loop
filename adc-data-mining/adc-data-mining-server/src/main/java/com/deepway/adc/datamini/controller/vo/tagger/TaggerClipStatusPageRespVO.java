package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;

/**
 * 打标最新态分页结果（G3，行视图）
 */
@Data
@Schema(description = "打标最新态分页结果")
public class TaggerClipStatusPageRespVO {

    @Schema(description = "符合条件的总记录数", example = "100")
    private long total;

    @Schema(description = "当前页打标状态行列表")
    private List<ClipTagStatusRowRespVO> rows;
}

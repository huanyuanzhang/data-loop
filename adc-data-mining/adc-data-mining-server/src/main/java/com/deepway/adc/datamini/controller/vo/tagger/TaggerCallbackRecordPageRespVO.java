package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;

/**
 * 失败回调记录分页结果（total + rows）
 */
@Data
@Schema(description = "失败回调记录分页结果")
public class TaggerCallbackRecordPageRespVO {

    @Schema(description = "符合条件的总记录数", example = "100")
    private long total;

    @Schema(description = "当前页记录列表（按 id 倒序，最新到达在前）")
    private List<TaggerCallbackRecordRespVO> rows;
}

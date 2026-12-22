package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;

/**
 * FAILED 缺口人工分页结果（pageNum + pageSize + total + totalPages + rows）
 */
@Data
@Schema(description = "FAILED 缺口人工分页结果")
public class TaggerFailedGapPageRespVO {

    @Schema(description = "当前页码（小于 1 收敛为 1）", example = "1")
    private long pageNum;

    @Schema(description = "每页条数（收敛到 [1, 200]）", example = "20")
    private long pageSize;

    @Schema(description = "符合条件的总记录数", example = "100")
    private long total;

    @Schema(description = "总页数", example = "5")
    private long totalPages;

    @Schema(description = "当前页记录列表（按 id 倒序）")
    private List<TaggerFailedGapRowVO> rows;
}

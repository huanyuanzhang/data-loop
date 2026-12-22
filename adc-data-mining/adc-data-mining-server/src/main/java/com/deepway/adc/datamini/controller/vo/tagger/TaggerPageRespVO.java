package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;

/**
 * Tagger 分页列表响应（G1 列表页）
 */
@Data
@Schema(description = "Tagger 分页列表响应")
public class TaggerPageRespVO {

    @Schema(description = "符合条件的总记录数")
    private long total;

    @Schema(description = "当前页 tagger 基础信息列表")
    private List<TaggerRespVO> rows;
}

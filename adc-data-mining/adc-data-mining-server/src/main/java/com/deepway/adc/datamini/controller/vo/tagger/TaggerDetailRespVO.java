package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;

/**
 * Tagger 详情聚合响应（替代 TaggerDetailBO 对外透出）
 */
@Data
@Schema(description = "Tagger 详情聚合响应")
public class TaggerDetailRespVO {

    @Schema(description = "Tagger 基础信息（含绑定流水线）")
    private TaggerRespVO tagger;

    @Schema(description = "版本历史（登记时间倒序）")
    private List<TaggerVersionRespVO> versions;

    @Schema(description = "适用范围规则")
    private List<TaggerScopeRespVO> scopes;

    @Schema(description = "标签关联列表")
    private List<TaggerTagRespVO> tagCodes;
}

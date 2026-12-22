package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;

/** 标签值打标情况树中的目录节点。 */
@Data
@Schema(description = "标签值打标情况目录节点")
public class TaggerTagValueTreeNodeRespVO {

    @Schema(description = "目录编码")
    private String categoryCode;

    @Schema(description = "目录名称")
    private String categoryName;

    @Schema(description = "目录层级")
    private Integer level;

    @Schema(description = "目录路径")
    private String categoryPath;

    @Schema(description = "下级目录")
    private List<TaggerTagValueTreeNodeRespVO> children;

    @Schema(description = "当前目录下的标签")
    private List<TaggerTagValueTreeTagRespVO> tags;
}

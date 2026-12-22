package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;

/** 标签值打标情况树中的标签节点。 */
@Data
@Schema(description = "标签值打标情况标签节点")
public class TaggerTagValueTreeTagRespVO {

    @Schema(description = "标签编码")
    private String tagCode;

    @Schema(description = "标签名称")
    private String tagName;

    @Schema(description = "所属目录编码")
    private String categoryCode;

    @Schema(description = "标签完整路径")
    private String tagPath;

    @Schema(description = "标签值类型")
    private String valueType;

    @Schema(description = "当前接口对应的标签值列表；仅 ENUM 类型有标签值选项")
    private List<String> tagValues;
}

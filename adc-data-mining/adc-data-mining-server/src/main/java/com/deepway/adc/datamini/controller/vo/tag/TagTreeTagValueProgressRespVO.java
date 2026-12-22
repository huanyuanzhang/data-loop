package com.deepway.adc.datamini.controller.vo.tag;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

@Data
@Schema(description = "标签值打标进度")
public class TagTreeTagValueProgressRespVO {
    @Schema(description = "标签值。非 ENUM/BOOL 类型固定为“无固定值”。")
    private String tagValue;
    @Schema(description = "是否已打标（是/否）。")
    private Boolean isTagged;
    @Schema(description = "该 tagger 打过的 clip 数，包含有值和无值。")
    private Long taggedClipCnt;
    @Schema(description = "产出该标签值的 clip 数。")
    private Long taggedValuedClipCnt;
    @Schema(description = "产出该标签值的帧数。")
    private Long taggedFrameCnt;
}

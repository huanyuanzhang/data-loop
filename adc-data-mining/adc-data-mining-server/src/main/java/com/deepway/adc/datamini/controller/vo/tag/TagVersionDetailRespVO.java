package com.deepway.adc.datamini.controller.vo.tag;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 标签树版本详情响应 VO。
 */
@Schema(description = "管理后台 - 标签树版本详情 Response VO")
@Data
@EqualsAndHashCode(callSuper = true)
public class TagVersionDetailRespVO extends TagVersionRespVO {

    @Schema(description = "版本快照中的目录总数。")
    private Integer totalCategories;

    @Schema(description = "版本快照中的标签总数。")
    private Integer totalTags;

    @Schema(description = "该版本相对提交时当前上线版本的结构化发布差异。")
    private TagVersionPublishedDiffRespVO publishedDiff;
}

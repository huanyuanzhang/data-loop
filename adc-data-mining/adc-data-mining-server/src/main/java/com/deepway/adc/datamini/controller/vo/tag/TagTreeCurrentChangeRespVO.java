package com.deepway.adc.datamini.controller.vo.tag;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;

/**
 * 管理后台当前草稿全量标签树响应 VO。
 *
 * <p>无变更版本时返回以上线树为基线的虚拟草稿，版本编码为空串。</p>
 */
@Schema(description = "管理后台 - 当前草稿全量标签树 Response VO")
@Data
public class TagTreeCurrentChangeRespVO {

    @Schema(description = "标签树版本编码，无变更版本时为空串。")
    private String versionCode;

    @Schema(description = "标签树版本状态，无变更版本时按草稿返回。")
    private Integer versionStatus;

    @Schema(description = "是否允许编辑，仅草稿状态为真。")
    private Boolean editable;

    @Schema(description = "标签树目录总数。")
    private Integer totalCategories;

    @Schema(description = "标签树标签总数。")
    private Integer totalTags;

    @Schema(description = "标签树根目录列表。")
    private List<TagTreeNodeRespVO> tree;
}

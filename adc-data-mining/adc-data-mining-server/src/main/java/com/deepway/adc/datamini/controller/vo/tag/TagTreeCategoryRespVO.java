package com.deepway.adc.datamini.controller.vo.tag;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * 标签树目录摘要响应 VO，不递归携带下级目录和标签。
 */
@Schema(description = "管理后台 - 标签树目录摘要 Response VO")
@Data
public class TagTreeCategoryRespVO {

    @Schema(description = "父目录编码，根目录为空字符串。")
    private String parentCategoryCode;

    @Schema(description = "目录编码。")
    private String categoryCode;

    @Schema(description = "目录名称。")
    private String categoryName;

    @Schema(description = "目录层级。")
    private Integer level;

    @Schema(description = "由各级目录编码组成的完整路径。")
    private String categoryPath;

    @Schema(description = "同级目录排序号。")
    private Integer sortOrder;

    @Schema(description = "目录用途说明。")
    private String description;

    @Schema(description = "目录启用状态。")
    private Integer status;

    @Schema(description = "目录创建人名称。")
    private String creator;

    @Schema(description = "目录创建时间。")
    private LocalDateTime createTime;

    @Schema(description = "目录最后更新人名称。")
    private String updater;

    @Schema(description = "目录最后更新时间。")
    private LocalDateTime updateTime;

    @Schema(description = "是否存在直接下级目录，用于前端决定是否显示展开入口。")
    private Boolean hasChildren;
}

package com.deepway.adc.datamini.api.tag.dto.resp;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 标签树目录节点 VO，同时承载下级目录和叶子标签集合。
 */
@Schema(description = "管理后台 - 标签树目录节点 Response VO")
@Data
public class TagTreeNodeRespDTO {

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

    @Schema(description = "下级目录，与标签列表按业务规则互斥。")
    private List<TagTreeNodeRespDTO> children;

    @Schema(description = "当前目录直接挂载的标签，与下级目录列表按业务规则互斥。")
    private List<TagTreeTagRespDTO> tags;
}

package com.deepway.adc.data.collection.api.tagging.dto;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;

/**
 * 打标台面板 Response DTO。计划明细按目录二级分组，一行明细 = 一个可点击按钮。
 */
@Schema(description = "打标台 - 面板 Response DTO")
@Data
public class TagStationPanelRespDTO {

    @Schema(description = "作业ID")
    private Long taskId;

    @Schema(description = "面板分组，按目录聚合")
    private List<PanelGroup> groups;

    /**
     * 面板分组（一个标签目录）。
     */
    @Schema(description = "打标台 - 面板分组")
    @Data
    public static class PanelGroup {

        @Schema(description = "目录编码")
        private String categoryCode;

        @Schema(description = "目录链快照，从根到叶子 [{categoryCode, categoryName}]，前端据此还原多级目录树")
        private List<TagCategoryNodeDTO> categoryPath;

        @Schema(description = "组内按钮列表")
        private List<PanelButton> buttons;
    }

    /**
     * 面板按钮（一条计划明细）。
     */
    @Schema(description = "打标台 - 面板按钮")
    @Data
    public static class PanelButton {

        @Schema(description = "计划明细按钮ID")
        private Long planItemId;

        @Schema(description = "标签定义编码")
        private String tagCode;

        @Schema(description = "标签定义名称")
        private String tagName;

        @Schema(description = "标签值类型：ENUM / BOOL")
        private String valueType;

        @Schema(description = "标签值")
        private String tagValue;

        @Schema(description = "排序号")
        private Integer sortOrder;
    }
}

package com.deepway.adc.data.collection.controller.admin.tagging.vo;

import com.deepway.adc.data.collection.api.tagging.dto.TagCategoryNodeDTO;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;

/**
 * 管理后台 - 打标面板 Response VO。
 *
 * <p>按 vehicleNo + bizDate 跨进行中计划合并去重后的标签面板，一行明细 = 一个可点击按钮。
 * 跨计划相同 (tagCode, tagValue) 按 sort_order ASC、plan_id ASC、id ASC 取首条保留。</p>
 */
@Schema(description = "管理后台 - 打标面板 Response VO")
@Data
public class TagPanelRespVO {

    @Schema(description = "命中的进行中打标计划ID列表，按 id 升序")
    private List<Long> planIds;

    @Schema(description = "面板分组，按目录聚合，保持目录首次出现顺序")
    private List<PanelGroup> groups;

    /**
     * 面板分组（一个标签目录）。
     */
    @Schema(description = "管理后台 - 打标面板分组")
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
    @Schema(description = "管理后台 - 打标面板按钮")
    @Data
    public static class PanelButton {

        @Schema(description = "计划明细按钮ID")
        private Long planItemId;

        @Schema(description = "所属打标计划ID，标识按钮来源计划")
        private Long planId;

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

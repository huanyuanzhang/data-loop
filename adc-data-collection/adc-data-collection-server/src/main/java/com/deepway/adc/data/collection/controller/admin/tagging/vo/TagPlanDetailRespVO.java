package com.deepway.adc.data.collection.controller.admin.tagging.vo;

import com.deepway.adc.data.collection.api.tagging.dto.TagCategoryNodeDTO;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.util.List;

/**
 * 打标计划详情 Response VO，在列表行基础上带全部标签明细。
 */
@Schema(description = "管理后台 - 打标计划详情 Response VO")
@Data
@EqualsAndHashCode(callSuper = true)
public class TagPlanDetailRespVO extends TagPlanRespVO {

    @Schema(description = "标签明细列表，按 sortOrder、id 升序")
    private List<TagPlanItemRespVO> items;

    /**
     * 计划标签明细 Response VO。
     */
    @Schema(description = "管理后台 - 计划标签明细 Response VO")
    @Data
    public static class TagPlanItemRespVO {

        @Schema(description = "明细ID")
        private Long id;

        @Schema(description = "标签定义编码")
        private String tagCode;

        @Schema(description = "标签定义名称快照")
        private String tagName;

        @Schema(description = "标签所属目录编码快照")
        private String categoryCode;

        @Schema(description = "标签所属目录链快照，从根到叶子 [{categoryCode, categoryName}]")
        private List<TagCategoryNodeDTO> categoryPath;

        @Schema(description = "标签值类型：ENUM / BOOL")
        private String valueType;

        @Schema(description = "标签值")
        private String tagValue;

        @Schema(description = "面板内按钮排序号")
        private Integer sortOrder;
    }
}

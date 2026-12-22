package com.deepway.adc.datamini.controller.vo.tag;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.util.List;

/**
 * 标签树版本发布差异响应 VO。
 */
@Schema(description = "管理后台 - 标签树版本发布差异 Response VO")
@Data
public class TagVersionPublishedDiffRespVO {

    @Schema(description = "生成差异时的当前上线版本编码，首次发布时为空。")
    private String baseVersionCode;

    @Schema(description = "本次变更的目标版本编码。")
    private String targetVersionCode;

    @Schema(description = "相对当前上线版本新增的目录和标签。")
    private TagTreeChangeItemGroupRespVO added;

    @Schema(description = "相对当前上线版本修改的目录和标签。")
    private TagTreeModifiedItemGroupRespVO modified;

    @Schema(description = "相对当前上线版本删除的目录和标签。")
    private TagTreeChangeItemGroupRespVO removed;

    /**
     * 发布差异中的新增或删除数据组。
     */
    @Schema(description = "标签树新增或删除数据组")
    @Data
    public static class TagTreeChangeItemGroupRespVO {

        @Schema(description = "目录完整数据列表。")
        private List<TagCategoryValueRespVO> categories;

        @Schema(description = "标签完整数据列表。")
        private List<TagTreeTagRespVO> tags;
    }

    /**
     * 发布差异中的修改数据组。
     */
    @Schema(description = "标签树修改数据组")
    @Data
    public static class TagTreeModifiedItemGroupRespVO {

        @Schema(description = "目录修改明细列表。")
        private List<TagCategoryModificationRespVO> categories;

        @Schema(description = "标签修改明细列表。")
        private List<TagDefinitionModificationRespVO> tags;
    }

    /**
     * 发布差异中的目录数据。
     */
    @Schema(description = "标签树发布差异目录数据")
    @Data
    @EqualsAndHashCode(callSuper = true)
    public static class TagCategoryValueRespVO extends TagTreeNodeRespVO {
    }

    /**
     * 单个目录修改明细。
     */
    @Schema(description = "标签树目录修改明细")
    @Data
    public static class TagCategoryModificationRespVO {

        @Schema(description = "用于定位目录的稳定业务编码。")
        private String categoryCode;

        @Schema(description = "修改前的目录完整数据。")
        private TagCategoryValueRespVO oldValue;

        @Schema(description = "修改后的目录完整数据。")
        private TagCategoryValueRespVO newValue;
    }

    /**
     * 单个标签修改明细。
     */
    @Schema(description = "标签树标签修改明细")
    @Data
    public static class TagDefinitionModificationRespVO {

        @Schema(description = "用于定位标签的稳定业务编码。")
        private String tagCode;

        @Schema(description = "修改前的标签完整数据。")
        private TagTreeTagRespVO oldValue;

        @Schema(description = "修改后的标签完整数据。")
        private TagTreeTagRespVO newValue;
    }
}

package com.deepway.adc.datamini.service.dto.tag;

import lombok.Data;
import lombok.EqualsAndHashCode;

import java.util.List;

/**
 * 待审核版本相对当前上线版本的冻结差异。
 *
 * <p>该对象同时用于审核展示和审核通过后的发布投影增量更新，字段必须保存完整的新旧值，
 * 不能依赖审核时重新计算。</p>
 */
@Data
public class TagTreePublishedDiffDTO {

    /** 生成差异时的当前上线版本编码；首次发布时为空。 */
    private String baseVersionCode;

    /** 本次待审核的目标版本编码。 */
    private String targetVersionCode;

    /** 相对上线版本新增的目录和标签。 */
    private TagTreeChangeItemGroup added;

    /** 相对上线版本修改的目录和标签，保留审核所需的新旧值。 */
    private TagTreeModifiedItemGroup modified;

    /** 相对上线版本删除的目录和标签。 */
    private TagTreeChangeItemGroup removed;

    /**
     * 新增或删除的数据集合。
     */
    @Data
    public static class TagTreeChangeItemGroup {

        /** 目录完整数据。 */
        private List<TagCategoryValue> categories;

        /** 标签完整数据。 */
        private List<TagDefinitionDTO> tags;
    }

    /**
     * 修改数据集合。
     */
    @Data
    public static class TagTreeModifiedItemGroup {

        /** 目录修改明细。 */
        private List<TagCategoryModification> categories;

        /** 标签修改明细。 */
        private List<TagDefinitionModification> tags;
    }

    /**
     * 单个目录修改明细。
     */
    @Data
    public static class TagCategoryModification {

        /** 用于定位当前发布目录的稳定业务编码。 */
        private String categoryCode;

        /** 修改前目录数据，供审核页面展示。 */
        private TagCategoryValue oldValue;

        /** 修改后目录数据，审核通过时写入发布表。 */
        private TagCategoryValue newValue;
    }

    /**
     * 单个标签修改明细。
     */
    @Data
    public static class TagDefinitionModification {

        /** 用于定位当前发布标签的稳定业务编码。 */
        private String tagCode;

        /** 修改前标签数据，供审核页面展示。 */
        private TagDefinitionDTO oldValue;

        /** 修改后标签数据，审核通过时写入发布表。 */
        private TagDefinitionDTO newValue;
    }

    /**
     * 发布差异中的完整目录数据，父子关系由稳定业务编码表达。
     */
    @Data
    @EqualsAndHashCode(callSuper = true)
    public static class TagCategoryValue extends TagCategoryDTO {
    }
}

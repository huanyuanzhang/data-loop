package com.deepway.adc.datamini.service.dto.tag;

import lombok.Data;

import java.util.List;

/**
 * 草稿相对 {@code snapshot_data} 基线的净变更。
 *
 * <p>同一业务编码只保留最终状态，避免每次编辑都向版本表写入完整快照。</p>
 */
@Data
public class TagTreeWorkingPatchDTO {

    private List<TagCategoryDTO> addedCategories;
    private List<TagCategoryDTO> updatedCategories;
    private List<String> removedCategoryCodes;
    private List<TagDefinitionDTO> addedTags;
    private List<TagDefinitionDTO> updatedTags;
    private List<String> removedTagCodes;
}

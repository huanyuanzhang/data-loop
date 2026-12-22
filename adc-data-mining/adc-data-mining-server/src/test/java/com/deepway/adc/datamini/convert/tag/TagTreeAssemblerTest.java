package com.deepway.adc.datamini.convert.tag;

import com.deepway.adc.datamini.enums.tag.TagEnableStatusEnum;
import com.deepway.adc.datamini.service.dto.tag.TagCategoryDTO;
import com.deepway.adc.datamini.service.dto.tag.TagDefinitionDTO;
import com.deepway.adc.datamini.service.dto.tag.TagTreeDTO;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;

/**
 * 标签树组装和出参过滤测试。
 */
class TagTreeAssemblerTest {

    @Test
    void shouldReturnOnlyEnabledTagCategoriesAndTags() {
        TagCategoryDTO enabledRootTagCategory = createTagCategory("", "cate_enabled_root", 1,
                TagEnableStatusEnum.ENABLED.getCode());
        TagCategoryDTO enabledLeafTagCategory = createTagCategory("cate_enabled_root", "cate_enabled_leaf", 1,
                TagEnableStatusEnum.ENABLED.getCode());
        enabledLeafTagCategory.setTags(new ArrayList<>(List.of(
                createTag("tag_enabled", TagEnableStatusEnum.ENABLED.getCode()),
                createTag("tag_offline", TagEnableStatusEnum.OFFLINE.getCode()))));
        TagCategoryDTO offlineTagCategory = createTagCategory("cate_enabled_root", "cate_offline", 2,
                TagEnableStatusEnum.OFFLINE.getCode());
        offlineTagCategory.setTags(new ArrayList<>(List.of(
                createTag("tag_under_offline_category", TagEnableStatusEnum.ENABLED.getCode()))));
        enabledRootTagCategory.setChildren(new ArrayList<>(List.of(enabledLeafTagCategory, offlineTagCategory)));

        TagTreeDTO publishedTagTree = TagTreeAssembler.empty();
        publishedTagTree.setVersionCode("v1.0.0");
        publishedTagTree.setTree(new ArrayList<>(List.of(enabledRootTagCategory)));
        TagTreeAssembler.normalize(publishedTagTree);

        TagTreeDTO enabledTagTree = TagTreeAssembler.filterEnabled(publishedTagTree);

        assertEquals("v1.0.0", enabledTagTree.getVersionCode());
        assertEquals(2, enabledTagTree.getTotalCategories());
        assertEquals(1, enabledTagTree.getTotalTags());
        assertEquals(List.of("cate_enabled_leaf"), enabledTagTree.getTree().get(0).getChildren().stream()
                .map(TagCategoryDTO::getCategoryCode).toList());
        assertEquals(List.of("tag_enabled"), enabledTagTree.getTree().get(0).getChildren().get(0).getTags().stream()
                .map(TagDefinitionDTO::getTagCode).toList());
        assertEquals(3, publishedTagTree.getTotalCategories());
        assertEquals(3, publishedTagTree.getTotalTags());
    }

    private TagCategoryDTO createTagCategory(String parentTagCategoryCode,
                                                String tagCategoryCode, Integer sortOrder,
                                                Integer tagCategoryStatus) {
        TagCategoryDTO tagTreeNode = new TagCategoryDTO();
        tagTreeNode.setParentCategoryCode(parentTagCategoryCode);
        tagTreeNode.setCategoryCode(tagCategoryCode);
        tagTreeNode.setSortOrder(sortOrder);
        tagTreeNode.setStatus(tagCategoryStatus);
        tagTreeNode.setChildren(new ArrayList<>());
        tagTreeNode.setTags(new ArrayList<>());
        return tagTreeNode;
    }

    private TagDefinitionDTO createTag(String tagCode, Integer tagStatus) {
        TagDefinitionDTO tagTreeTag = new TagDefinitionDTO();
        tagTreeTag.setTagCode(tagCode);
        tagTreeTag.setStatus(tagStatus);
        return tagTreeTag;
    }
}

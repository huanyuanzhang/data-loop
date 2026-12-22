package com.deepway.adc.datamini.convert.tag;

import com.deepway.adc.framework.common.util.json.JsonUtils;
import com.deepway.adc.datamini.service.dto.tag.TagCategoryDTO;
import com.deepway.adc.datamini.service.dto.tag.TagDefinitionDTO;
import com.deepway.adc.datamini.service.dto.tag.TagTreeDTO;
import com.deepway.adc.datamini.service.dto.tag.TagTreePublishedDiffDTO;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 标签树冻结发布差异计算测试。
 */
class TagTreeDiffCalculatorTest {

    @Test
    void shouldBuildExecutableCamelCasePublishedDiff() {
        TagTreeDTO baseTagTree = createTagTree("v1.0.0",
                createTagCategory(1, "cate_modified", "修改前目录",
                        createTag("tag_modified", "修改前标签", "cate_modified"),
                        createTag("tag_removed", "删除标签", "cate_modified")),
                createTagCategory(2, "cate_removed", "删除目录"));
        TagTreeDTO targetTagTree = createTagTree("v1.0.1",
                createTagCategory(1, "cate_modified", "修改后目录",
                        createTag("tag_modified", "修改后标签", "cate_modified"),
                        createTag("tag_added", "新增标签", "cate_modified")),
                createTagCategory(3, "cate_added", "新增目录"));

        TagTreePublishedDiffDTO tagTreePublishedDiffDTO = TagTreeDiffCalculator.calculate(baseTagTree, targetTagTree);

        assertEquals("v1.0.0", tagTreePublishedDiffDTO.getBaseVersionCode());
        assertEquals("v1.0.1", tagTreePublishedDiffDTO.getTargetVersionCode());
        assertEquals(List.of("cate_added"), tagTreePublishedDiffDTO.getAdded().getCategories().stream()
                .map(TagTreePublishedDiffDTO.TagCategoryValue::getCategoryCode).toList());
        assertEquals(List.of("cate_modified"), tagTreePublishedDiffDTO.getModified().getCategories().stream()
                .map(TagTreePublishedDiffDTO.TagCategoryModification::getCategoryCode).toList());
        assertEquals(List.of("cate_removed"), tagTreePublishedDiffDTO.getRemoved().getCategories().stream()
                .map(TagTreePublishedDiffDTO.TagCategoryValue::getCategoryCode).toList());
        assertEquals(List.of("tag_added"), tagTreePublishedDiffDTO.getAdded().getTags().stream()
                .map(TagDefinitionDTO::getTagCode).toList());
        assertEquals(List.of("tag_modified"), tagTreePublishedDiffDTO.getModified().getTags().stream()
                .map(TagTreePublishedDiffDTO.TagDefinitionModification::getTagCode).toList());
        assertEquals(List.of("tag_removed"), tagTreePublishedDiffDTO.getRemoved().getTags().stream()
                .map(TagDefinitionDTO::getTagCode).toList());

        String tagTreePublishedDiffJson = JsonUtils.toJsonString(tagTreePublishedDiffDTO);
        assertTrue(tagTreePublishedDiffJson.contains("baseVersionCode"));
        assertTrue(tagTreePublishedDiffJson.contains("targetVersionCode"));
        assertFalse(tagTreePublishedDiffJson.contains("base_version"));
    }

    @Test
    void shouldCompareParentCategoryByCode() {
        TagCategoryDTO baseParentTagCategory = createTagCategory(
                10, "cate_parent", "父目录");
        TagCategoryDTO baseChildTagCategory = createTagCategory(
                11, "cate_child", "子目录");
        baseParentTagCategory.setSortOrder(0);
        baseChildTagCategory.setSortOrder(0);
        baseParentTagCategory.getChildren().add(baseChildTagCategory);
        TagTreeDTO baseTagTree = createTagTree("v1.0.0", baseParentTagCategory);

        TagCategoryDTO targetParentTagCategory = createTagCategory(
                10, "cate_parent", "父目录");
        TagCategoryDTO targetChildTagCategory = createTagCategory(
                11, "cate_child", "子目录");
        targetParentTagCategory.setSortOrder(0);
        targetChildTagCategory.setSortOrder(0);
        targetParentTagCategory.getChildren().add(targetChildTagCategory);
        TagTreeDTO targetTagTree = createTagTree("v1.0.1", targetParentTagCategory);

        TagTreePublishedDiffDTO tagTreePublishedDiffDTO = TagTreeDiffCalculator.calculate(
                baseTagTree, targetTagTree);

        assertTrue(tagTreePublishedDiffDTO.getAdded().getCategories().isEmpty());
        assertTrue(tagTreePublishedDiffDTO.getModified().getCategories().isEmpty());
        assertTrue(tagTreePublishedDiffDTO.getRemoved().getCategories().isEmpty());
    }

    private TagTreeDTO createTagTree(String tagTreeVersionCode,
                                    TagCategoryDTO... tagTreeNodeArray) {
        TagTreeDTO tagTree = TagTreeAssembler.empty();
        tagTree.setVersionCode(tagTreeVersionCode);
        tagTree.setTree(new ArrayList<>(List.of(tagTreeNodeArray)));
        TagTreeAssembler.normalize(tagTree);
        return tagTree;
    }

    private TagCategoryDTO createTagCategory(Integer sortOrder, String tagCategoryCode,
                                                 String tagCategoryName,
                                            TagDefinitionDTO... tagTreeTagArray) {
        TagCategoryDTO tagTreeNode = new TagCategoryDTO();
        tagTreeNode.setParentCategoryCode("");
        tagTreeNode.setCategoryCode(tagCategoryCode);
        tagTreeNode.setCategoryName(tagCategoryName);
        tagTreeNode.setLevel(1);
        tagTreeNode.setCategoryPath(tagCategoryCode);
        tagTreeNode.setSortOrder(sortOrder);
        tagTreeNode.setStatus(1);
        tagTreeNode.setChildren(new ArrayList<>());
        tagTreeNode.setTags(new ArrayList<>(List.of(tagTreeTagArray)));
        return tagTreeNode;
    }

    private TagDefinitionDTO createTag(String tagDefinitionCode,
                                        String tagDefinitionName, String tagCategoryCode) {
        TagDefinitionDTO tagTreeTag = new TagDefinitionDTO();
        tagTreeTag.setTagCode(tagDefinitionCode);
        tagTreeTag.setTagName(tagDefinitionName);
        tagTreeTag.setCategoryCode(tagCategoryCode);
        tagTreeTag.setTagPath(tagCategoryCode + "." + tagDefinitionCode);
        tagTreeTag.setValueType("BOOL");
        tagTreeTag.setStatus(1);
        return tagTreeTag;
    }
}

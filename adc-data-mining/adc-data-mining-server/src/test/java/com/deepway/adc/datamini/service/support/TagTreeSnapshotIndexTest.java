package com.deepway.adc.datamini.service.support;

import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.datamini.convert.tag.TagTreeAssembler;
import com.deepway.adc.datamini.repository.query.tag.TagCategoryPageQuery;
import com.deepway.adc.datamini.repository.query.tag.TagDefinitionPageQuery;
import com.deepway.adc.datamini.service.dto.tag.TagCategoryDTO;
import com.deepway.adc.datamini.service.dto.tag.TagDefinitionDTO;
import com.deepway.adc.datamini.service.dto.tag.TagTreeDTO;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class TagTreeSnapshotIndexTest {

    private TagTreeSnapshotIndex tagTreeSnapshotIndex;

    @BeforeEach
    void setUp() {
        TagTreeDTO tagTreeSnapshot = buildTagTreeSnapshot();
        TagTreeAssembler.normalize(tagTreeSnapshot);
        tagTreeSnapshotIndex = new TagTreeSnapshotIndex(tagTreeSnapshot);
    }

    @Test
    void shouldSearchTagCategoryAcrossWholeSnapshot() {
        TagCategoryPageQuery tagCategoryPageQuery = new TagCategoryPageQuery();
        tagCategoryPageQuery.setTagCategoryKeyword("属性");
        tagCategoryPageQuery.setParentTagCategoryCode("");
        tagCategoryPageQuery.setPageNo(1);
        tagCategoryPageQuery.setPageSize(10);

        PageResult<TagCategoryDTO> tagCategoryPage = tagTreeSnapshotIndex
                .getTagCategoryPage(tagCategoryPageQuery);

        assertEquals(1L, tagCategoryPage.getTotal());
        assertEquals("cate_target_attribute", tagCategoryPage.getList().get(0).getCategoryCode());
    }

    @Test
    void shouldPageOnlyDirectTagsForSelectedTagCategory() {
        TagDefinitionPageQuery tagDefinitionPageQuery = new TagDefinitionPageQuery();
        tagDefinitionPageQuery.setTagCategoryCode("cate_target_attribute");
        tagDefinitionPageQuery.setPageNo(1);
        tagDefinitionPageQuery.setPageSize(10);

        PageResult<TagDefinitionDTO> tagDefinitionPage = tagTreeSnapshotIndex
                .getTagDefinitionPage(tagDefinitionPageQuery);

        assertEquals(1L, tagDefinitionPage.getTotal());
        assertEquals("tag_target_distance", tagDefinitionPage.getList().get(0).getTagCode());

        tagDefinitionPageQuery.setTagCategoryCode("cate_target");
        PageResult<TagDefinitionDTO> parentTagDefinitionPage = tagTreeSnapshotIndex
                .getTagDefinitionPage(tagDefinitionPageQuery);
        assertEquals(0L, parentTagDefinitionPage.getTotal());
    }

    @Test
    void shouldReadTagValueUnitByCode() {
        assertTrue(tagTreeSnapshotIndex.containsTagDefinition("tag_target_distance"));
        assertEquals("m", tagTreeSnapshotIndex.getTagValueUnit("tag_target_distance"));
        assertFalse(tagTreeSnapshotIndex.containsTagDefinition("tag_missing"));
    }

    private TagTreeDTO buildTagTreeSnapshot() {
        TagCategoryDTO targetTagCategory = createTagCategory(
                "", "cate_target", "目标", 1);
        TagCategoryDTO targetAttributeTagCategory = createTagCategory(
                "cate_target", "cate_target_attribute", "目标物属性", 2);
        targetAttributeTagCategory.getTags().add(createTagDefinition(
                "tag_target_distance", "目标距离", "cate_target_attribute"));
        targetTagCategory.getChildren().add(targetAttributeTagCategory);

        TagCategoryDTO sceneTagCategory = createTagCategory(
                "", "cate_scene", "场景", 1);
        TagTreeDTO tagTreeSnapshot = TagTreeAssembler.empty();
        tagTreeSnapshot.setVersionCode("v1");
        tagTreeSnapshot.setTree(new ArrayList<>(List.of(targetTagCategory, sceneTagCategory)));
        return tagTreeSnapshot;
    }

    private TagCategoryDTO createTagCategory(String parentTagCategoryCode,
                                                 String tagCategoryCode, String tagCategoryName,
                                                 Integer tagCategoryLevel) {
        TagCategoryDTO tagTreeNode = new TagCategoryDTO();
        tagTreeNode.setParentCategoryCode(parentTagCategoryCode);
        tagTreeNode.setCategoryCode(tagCategoryCode);
        tagTreeNode.setCategoryName(tagCategoryName);
        tagTreeNode.setLevel(tagCategoryLevel);
        tagTreeNode.setSortOrder(0);
        tagTreeNode.setStatus(1);
        tagTreeNode.setChildren(new ArrayList<>());
        tagTreeNode.setTags(new ArrayList<>());
        return tagTreeNode;
    }

    private TagDefinitionDTO createTagDefinition(String tagDefinitionCode,
                                                  String tagDefinitionName, String tagCategoryCode) {
        TagDefinitionDTO tagTreeTag = new TagDefinitionDTO();
        tagTreeTag.setTagCode(tagDefinitionCode);
        tagTreeTag.setTagName(tagDefinitionName);
        tagTreeTag.setCategoryCode(tagCategoryCode);
        tagTreeTag.setValueType("NUMBER");
        tagTreeTag.setValueUnit("m");
        tagTreeTag.setStatus(1);
        return tagTreeTag;
    }
}

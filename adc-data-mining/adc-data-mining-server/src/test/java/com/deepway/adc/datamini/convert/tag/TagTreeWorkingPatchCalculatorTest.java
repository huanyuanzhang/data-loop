package com.deepway.adc.datamini.convert.tag;

import com.deepway.adc.datamini.service.dto.tag.TagCategoryDTO;
import com.deepway.adc.datamini.service.dto.tag.TagDefinitionDTO;
import com.deepway.adc.datamini.service.dto.tag.TagTreeDTO;
import com.deepway.adc.datamini.service.dto.tag.TagTreeWorkingPatchDTO;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;

class TagTreeWorkingPatchCalculatorTest {

    @Test
    void shouldRestoreCurrentTreeFromBaseAndWorkingPatch() {
        TagTreeDTO baseTagTree = buildBaseTagTree();
        TagTreeDTO currentTagTree = TagTreeAssembler.deepCopy(baseTagTree);
        currentTagTree.getTree().get(0).setCategoryName("车辆信息（已调整）");
        currentTagTree.getTree().get(0).getChildren().get(0).getTags().clear();
        TagCategoryDTO addedTagCategory = createTagCategory("", "cate_road", "道路信息", 1);
        addedTagCategory.getTags().add(createTagDefinition("tag_road_level", "道路等级", "cate_road"));
        currentTagTree.getTree().add(addedTagCategory);
        TagTreeAssembler.normalize(currentTagTree);

        TagTreeWorkingPatchDTO tagTreeWorkingPatchDTO = TagTreeWorkingPatchCalculator.calculate(
                baseTagTree, currentTagTree);
        TagTreeDTO restoredTagTree = TagTreeWorkingPatchCalculator.apply(baseTagTree, tagTreeWorkingPatchDTO);

        assertEquals(TagTreeAssembler.toJson(currentTagTree), TagTreeAssembler.toJson(restoredTagTree));
    }

    private TagTreeDTO buildBaseTagTree() {
        TagCategoryDTO rootTagCategory = createTagCategory("", "cate_vehicle", "车辆信息", 1);
        TagCategoryDTO childTagCategory = createTagCategory(
                "cate_vehicle", "cate_vehicle_basic", "基础信息", 2);
        childTagCategory.getTags().add(createTagDefinition(
                "tag_vehicle_type", "车辆类型", "cate_vehicle_basic"));
        rootTagCategory.getChildren().add(childTagCategory);
        TagTreeDTO tagTree = TagTreeAssembler.empty();
        tagTree.setVersionCode("v1");
        tagTree.setTree(new ArrayList<>(List.of(rootTagCategory)));
        TagTreeAssembler.normalize(tagTree);
        return tagTree;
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
        tagTreeTag.setValueType("STRING");
        tagTreeTag.setStatus(1);
        return tagTreeTag;
    }
}

package com.deepway.adc.datamini.convert.tag;

import com.deepway.adc.datamini.service.dto.tag.TagCategoryDTO;
import com.deepway.adc.datamini.service.dto.tag.TagTreeDTO;
import com.deepway.adc.datamini.service.dto.tag.TagDefinitionDTO;
import com.deepway.adc.datamini.service.dto.tag.TagTreePublishedDiffDTO;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;
import java.util.function.Function;

/**
 * 标签树版本发布差异计算器。
 *
 * <p>目录和标签使用稳定业务编码作为比较键，数据库主键只作为发布数据的一部分保留，
 * 不参与版本差异判断。</p>
 */
public final class TagTreeDiffCalculator {

    private TagTreeDiffCalculator() {
    }

    /**
     * 计算目标版本相对当前上线版本的可执行增量差异。
     */
    public static TagTreePublishedDiffDTO calculate(TagTreeDTO baseTagTree, TagTreeDTO targetTagTree) {
        Map<String, TagCategoryDTO> baseTagCategoryMap = toMap(
                TagTreeAssembler.flattenNodes(baseTagTree), TagCategoryDTO::getCategoryCode);
        Map<String, TagCategoryDTO> targetTagCategoryMap = toMap(
                TagTreeAssembler.flattenNodes(targetTagTree), TagCategoryDTO::getCategoryCode);
        Map<String, TagDefinitionDTO> baseTagDefinitionMap = toMap(
                TagTreeAssembler.flattenTags(baseTagTree), TagDefinitionDTO::getTagCode);
        Map<String, TagDefinitionDTO> targetTagDefinitionMap = toMap(
                TagTreeAssembler.flattenTags(targetTagTree), TagDefinitionDTO::getTagCode);
        TagTreePublishedDiffDTO tagTreePublishedDiffDTO = createEmptyTagTreePublishedDiff();
        tagTreePublishedDiffDTO.setBaseVersionCode(baseTagTree.getVersionCode());
        tagTreePublishedDiffDTO.setTargetVersionCode(targetTagTree.getVersionCode());
        calculateTagCategoryDiff(baseTagCategoryMap, targetTagCategoryMap, tagTreePublishedDiffDTO);
        calculateTagDefinitionDiff(baseTagDefinitionMap, targetTagDefinitionMap, tagTreePublishedDiffDTO);
        return tagTreePublishedDiffDTO;
    }

    /**
     * 目录父级直接使用业务编码比较，不依赖数据库主键或版本临时编号。
     */
    private static void calculateTagCategoryDiff(
            Map<String, TagCategoryDTO> baseTagCategoryMap,
            Map<String, TagCategoryDTO> targetTagCategoryMap,
            TagTreePublishedDiffDTO tagTreePublishedDiffDTO) {
        targetTagCategoryMap.forEach((tagCategoryCode, targetTagCategory) -> {
            TagCategoryDTO baseTagCategory = baseTagCategoryMap.get(tagCategoryCode);
            if (baseTagCategory == null) {
                tagTreePublishedDiffDTO.getAdded().getCategories().add(
                        copyTagCategory(targetTagCategory));
                return;
            }
            if (sameTagCategory(baseTagCategory, targetTagCategory)) {
                return;
            }
            TagTreePublishedDiffDTO.TagCategoryModification tagCategoryModification =
                    new TagTreePublishedDiffDTO.TagCategoryModification();
            tagCategoryModification.setCategoryCode(tagCategoryCode);
            tagCategoryModification.setOldValue(copyTagCategory(baseTagCategory));
            tagCategoryModification.setNewValue(copyTagCategory(targetTagCategory));
            tagTreePublishedDiffDTO.getModified().getCategories().add(tagCategoryModification);
        });
        baseTagCategoryMap.forEach((tagCategoryCode, baseTagCategory) -> {
            if (!targetTagCategoryMap.containsKey(tagCategoryCode)) {
                tagTreePublishedDiffDTO.getRemoved().getCategories().add(
                        copyTagCategory(baseTagCategory));
            }
        });
    }

    /**
     * 标签以 tagCode 为稳定键，新增、修改和删除结果互斥。
     */
    private static void calculateTagDefinitionDiff(
            Map<String, TagDefinitionDTO> baseTagDefinitionMap,
            Map<String, TagDefinitionDTO> targetTagDefinitionMap,
            TagTreePublishedDiffDTO tagTreePublishedDiffDTO) {
        targetTagDefinitionMap.forEach((tagDefinitionCode, targetTagDefinition) -> {
            TagDefinitionDTO baseTagDefinition = baseTagDefinitionMap.get(tagDefinitionCode);
            if (baseTagDefinition == null) {
                tagTreePublishedDiffDTO.getAdded().getTags().add(TagTreeAssembler.copyTag(targetTagDefinition));
                return;
            }
            if (sameTagDefinition(baseTagDefinition, targetTagDefinition)) {
                return;
            }
            TagTreePublishedDiffDTO.TagDefinitionModification tagDefinitionModification =
                    new TagTreePublishedDiffDTO.TagDefinitionModification();
            tagDefinitionModification.setTagCode(tagDefinitionCode);
            tagDefinitionModification.setOldValue(TagTreeAssembler.copyTag(baseTagDefinition));
            tagDefinitionModification.setNewValue(TagTreeAssembler.copyTag(targetTagDefinition));
            tagTreePublishedDiffDTO.getModified().getTags().add(tagDefinitionModification);
        });
        baseTagDefinitionMap.forEach((tagDefinitionCode, baseTagDefinition) -> {
            if (!targetTagDefinitionMap.containsKey(tagDefinitionCode)) {
                tagTreePublishedDiffDTO.getRemoved().getTags().add(TagTreeAssembler.copyTag(baseTagDefinition));
            }
        });
    }

    private static boolean sameTagCategory(TagCategoryDTO baseTagCategory,
                                           TagCategoryDTO targetTagCategory) {
        return Objects.equals(baseTagCategory.getParentCategoryCode(),
                targetTagCategory.getParentCategoryCode())
                && Objects.equals(baseTagCategory.getCategoryName(), targetTagCategory.getCategoryName())
                && Objects.equals(baseTagCategory.getLevel(), targetTagCategory.getLevel())
                && Objects.equals(baseTagCategory.getCategoryPath(), targetTagCategory.getCategoryPath())
                && Objects.equals(baseTagCategory.getSortOrder(), targetTagCategory.getSortOrder())
                && Objects.equals(baseTagCategory.getDescription(), targetTagCategory.getDescription())
                && Objects.equals(baseTagCategory.getStatus(), targetTagCategory.getStatus());
    }

    private static TagTreePublishedDiffDTO.TagCategoryValue copyTagCategory(
            TagCategoryDTO sourceTagCategory) {
        TagTreePublishedDiffDTO.TagCategoryValue targetTagCategory =
                new TagTreePublishedDiffDTO.TagCategoryValue();
        targetTagCategory.setParentCategoryCode(sourceTagCategory.getParentCategoryCode());
        targetTagCategory.setCategoryCode(sourceTagCategory.getCategoryCode());
        targetTagCategory.setCategoryName(sourceTagCategory.getCategoryName());
        targetTagCategory.setLevel(sourceTagCategory.getLevel());
        targetTagCategory.setCategoryPath(sourceTagCategory.getCategoryPath());
        targetTagCategory.setSortOrder(sourceTagCategory.getSortOrder());
        targetTagCategory.setDescription(sourceTagCategory.getDescription());
        targetTagCategory.setStatus(sourceTagCategory.getStatus());
        targetTagCategory.setCreator(sourceTagCategory.getCreator());
        targetTagCategory.setCreateTime(sourceTagCategory.getCreateTime());
        targetTagCategory.setUpdater(sourceTagCategory.getUpdater());
        targetTagCategory.setUpdateTime(sourceTagCategory.getUpdateTime());
        targetTagCategory.setChildren(new ArrayList<>());
        targetTagCategory.setTags(new ArrayList<>());
        return targetTagCategory;
    }

    private static TagTreePublishedDiffDTO createEmptyTagTreePublishedDiff() {
        TagTreePublishedDiffDTO tagTreePublishedDiffDTO = new TagTreePublishedDiffDTO();
        tagTreePublishedDiffDTO.setAdded(createEmptyTagTreeChangeItemGroup());
        tagTreePublishedDiffDTO.setModified(createEmptyTagTreeModifiedItemGroup());
        tagTreePublishedDiffDTO.setRemoved(createEmptyTagTreeChangeItemGroup());
        return tagTreePublishedDiffDTO;
    }

    private static TagTreePublishedDiffDTO.TagTreeChangeItemGroup createEmptyTagTreeChangeItemGroup() {
        TagTreePublishedDiffDTO.TagTreeChangeItemGroup tagTreeChangeItemGroup =
                new TagTreePublishedDiffDTO.TagTreeChangeItemGroup();
        tagTreeChangeItemGroup.setCategories(new ArrayList<>());
        tagTreeChangeItemGroup.setTags(new ArrayList<>());
        return tagTreeChangeItemGroup;
    }

    private static TagTreePublishedDiffDTO.TagTreeModifiedItemGroup createEmptyTagTreeModifiedItemGroup() {
        TagTreePublishedDiffDTO.TagTreeModifiedItemGroup tagTreeModifiedItemGroup =
                new TagTreePublishedDiffDTO.TagTreeModifiedItemGroup();
        tagTreeModifiedItemGroup.setCategories(new ArrayList<>());
        tagTreeModifiedItemGroup.setTags(new ArrayList<>());
        return tagTreeModifiedItemGroup;
    }

    private static boolean sameTagDefinition(TagDefinitionDTO baseTagDefinition,
                                             TagDefinitionDTO targetTagDefinition) {
        return Objects.equals(baseTagDefinition.getTagName(), targetTagDefinition.getTagName())
                && Objects.equals(baseTagDefinition.getCategoryCode(), targetTagDefinition.getCategoryCode())
                && Objects.equals(baseTagDefinition.getTagPath(), targetTagDefinition.getTagPath())
                && Objects.equals(baseTagDefinition.getValueType(), targetTagDefinition.getValueType())
                && Objects.equals(baseTagDefinition.getValueConfig(), targetTagDefinition.getValueConfig())
                && Objects.equals(baseTagDefinition.getValueUnit(), targetTagDefinition.getValueUnit())
                && Objects.equals(baseTagDefinition.getDescription(), targetTagDefinition.getDescription())
                && Objects.equals(baseTagDefinition.getStatus(), targetTagDefinition.getStatus());
    }

    private static <T> Map<String, T> toMap(Iterable<T> sourceIterable,
                                            Function<T, String> businessCodeGetter) {
        Map<String, T> businessObjectMap = new LinkedHashMap<>();
        for (T sourceObject : sourceIterable) {
            businessObjectMap.put(businessCodeGetter.apply(sourceObject), sourceObject);
        }
        return businessObjectMap;
    }
}

package com.deepway.adc.datamini.convert.tag;

import com.deepway.adc.datamini.service.dto.tag.TagCategoryDTO;
import com.deepway.adc.datamini.service.dto.tag.TagTreeDTO;
import com.deepway.adc.datamini.service.dto.tag.TagDefinitionDTO;
import com.deepway.adc.datamini.service.dto.tag.TagTreeWorkingPatchDTO;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * 标签树草稿净变更计算与应用工具。
 */
public final class TagTreeWorkingPatchCalculator {

    private TagTreeWorkingPatchCalculator() {
    }

    /**
     * 计算当前草稿相对固定基线的最终净变更，而不是追加每一次操作日志。
     *
     * <p>业务编码是跨发布稳定的比较键；新增后又删除的对象不会出现在最终补丁中。</p>
     */
    public static TagTreeWorkingPatchDTO calculate(TagTreeDTO baseTagTree, TagTreeDTO currentTagTree) {
        Map<String, TagCategoryDTO> baseTagCategoryMap = toMap(
                TagTreeAssembler.flattenNodes(baseTagTree), TagCategoryDTO::getCategoryCode);
        Map<String, TagCategoryDTO> currentTagCategoryMap = toMap(
                TagTreeAssembler.flattenNodes(currentTagTree), TagCategoryDTO::getCategoryCode);
        Map<String, TagDefinitionDTO> baseTagDefinitionMap = toMap(
                TagTreeAssembler.flattenTags(baseTagTree), TagDefinitionDTO::getTagCode);
        Map<String, TagDefinitionDTO> currentTagDefinitionMap = toMap(
                TagTreeAssembler.flattenTags(currentTagTree), TagDefinitionDTO::getTagCode);

        // 分别比较基线和当前集合，生成新增、最终修改和删除三个互斥结果集。
        TagTreeWorkingPatchDTO tagTreeWorkingPatchDTO = createEmptyWorkingPatch();
        currentTagCategoryMap.forEach((tagCategoryCode, currentTagTreeNode) -> {
            TagCategoryDTO baseTagTreeNode = baseTagCategoryMap.get(tagCategoryCode);
            if (baseTagTreeNode == null) {
                tagTreeWorkingPatchDTO.getAddedCategories().add(
                        TagTreeAssembler.copyNodeWithoutDescendants(currentTagTreeNode));
            } else if (!sameCategory(baseTagTreeNode, currentTagTreeNode)) {
                tagTreeWorkingPatchDTO.getUpdatedCategories().add(
                        TagTreeAssembler.copyNodeWithoutDescendants(currentTagTreeNode));
            }
        });
        baseTagCategoryMap.keySet().stream()
                .filter(tagCategoryCode -> !currentTagCategoryMap.containsKey(tagCategoryCode))
                .forEach(tagTreeWorkingPatchDTO.getRemovedCategoryCodes()::add);

        currentTagDefinitionMap.forEach((tagDefinitionCode, currentTagTreeTag) -> {
            TagDefinitionDTO baseTagTreeTag = baseTagDefinitionMap.get(tagDefinitionCode);
            if (baseTagTreeTag == null) {
                tagTreeWorkingPatchDTO.getAddedTags().add(TagTreeAssembler.copyTag(currentTagTreeTag));
            } else if (!sameTag(baseTagTreeTag, currentTagTreeTag)) {
                tagTreeWorkingPatchDTO.getUpdatedTags().add(TagTreeAssembler.copyTag(currentTagTreeTag));
            }
        });
        baseTagDefinitionMap.keySet().stream()
                .filter(tagDefinitionCode -> !currentTagDefinitionMap.containsKey(tagDefinitionCode))
                .forEach(tagTreeWorkingPatchDTO.getRemovedTagCodes()::add);
        return tagTreeWorkingPatchDTO;
    }

    /**
     * 将净变更应用到基线的扁平副本，再统一重建父子关系和路径。
     */
    public static TagTreeDTO apply(TagTreeDTO baseTagTree, TagTreeWorkingPatchDTO tagTreeWorkingPatchDTO) {
        if (tagTreeWorkingPatchDTO == null) {
            return TagTreeAssembler.deepCopy(baseTagTree);
        }
        Map<String, TagCategoryDTO> tagCategoryMap = toMap(
                TagTreeAssembler.flattenNodes(baseTagTree).stream()
                        .map(TagTreeAssembler::copyNodeWithoutDescendants).toList(),
                TagCategoryDTO::getCategoryCode);
        Map<String, TagDefinitionDTO> tagDefinitionMap = toMap(
                TagTreeAssembler.flattenTags(baseTagTree).stream().map(TagTreeAssembler::copyTag).toList(),
                TagDefinitionDTO::getTagCode);

        // 先删除再覆盖新增和修改，确保同一业务编码最终只保留补丁中的最新状态。
        safeList(tagTreeWorkingPatchDTO.getRemovedTagCodes()).forEach(tagDefinitionMap::remove);
        safeList(tagTreeWorkingPatchDTO.getRemovedCategoryCodes()).forEach(tagCategoryMap::remove);
        safeList(tagTreeWorkingPatchDTO.getAddedCategories()).forEach(tagTreeNode ->
                tagCategoryMap.put(tagTreeNode.getCategoryCode(),
                        TagTreeAssembler.copyNodeWithoutDescendants(tagTreeNode)));
        safeList(tagTreeWorkingPatchDTO.getUpdatedCategories()).forEach(tagTreeNode ->
                tagCategoryMap.put(tagTreeNode.getCategoryCode(),
                        TagTreeAssembler.copyNodeWithoutDescendants(tagTreeNode)));
        safeList(tagTreeWorkingPatchDTO.getAddedTags()).forEach(tagTreeTag ->
                tagDefinitionMap.put(tagTreeTag.getTagCode(), TagTreeAssembler.copyTag(tagTreeTag)));
        safeList(tagTreeWorkingPatchDTO.getUpdatedTags()).forEach(tagTreeTag ->
                tagDefinitionMap.put(tagTreeTag.getTagCode(), TagTreeAssembler.copyTag(tagTreeTag)));
        // 扁平集合应用补丁后统一重建父子关系，避免移动目录时残留旧父节点引用。
        return TagTreeAssembler.rebuild(baseTagTree.getVersionCode(),
                List.copyOf(tagCategoryMap.values()), List.copyOf(tagDefinitionMap.values()));
    }

    private static boolean sameCategory(TagCategoryDTO firstTagTreeNode, TagCategoryDTO secondTagTreeNode) {
        return Objects.equals(firstTagTreeNode.getParentCategoryCode(),
                secondTagTreeNode.getParentCategoryCode())
                && Objects.equals(firstTagTreeNode.getCategoryName(), secondTagTreeNode.getCategoryName())
                && Objects.equals(firstTagTreeNode.getLevel(), secondTagTreeNode.getLevel())
                && Objects.equals(firstTagTreeNode.getCategoryPath(), secondTagTreeNode.getCategoryPath())
                && Objects.equals(firstTagTreeNode.getSortOrder(), secondTagTreeNode.getSortOrder())
                && Objects.equals(firstTagTreeNode.getDescription(), secondTagTreeNode.getDescription())
                && Objects.equals(firstTagTreeNode.getStatus(), secondTagTreeNode.getStatus());
    }

    private static boolean sameTag(TagDefinitionDTO firstTagTreeTag, TagDefinitionDTO secondTagTreeTag) {
        return Objects.equals(firstTagTreeTag.getTagName(), secondTagTreeTag.getTagName())
                && Objects.equals(firstTagTreeTag.getCategoryCode(), secondTagTreeTag.getCategoryCode())
                && Objects.equals(firstTagTreeTag.getTagPath(), secondTagTreeTag.getTagPath())
                && Objects.equals(firstTagTreeTag.getValueType(), secondTagTreeTag.getValueType())
                && Objects.equals(firstTagTreeTag.getValueConfig(), secondTagTreeTag.getValueConfig())
                && Objects.equals(firstTagTreeTag.getValueUnit(), secondTagTreeTag.getValueUnit())
                && Objects.equals(firstTagTreeTag.getDescription(), secondTagTreeTag.getDescription())
                && Objects.equals(firstTagTreeTag.getStatus(), secondTagTreeTag.getStatus());
    }

    private static <T> Map<String, T> toMap(List<T> sourceList, Function<T, String> businessCodeGetter) {
        return sourceList.stream().collect(Collectors.toMap(businessCodeGetter, Function.identity(),
                (firstValue, secondValue) -> secondValue, LinkedHashMap::new));
    }

    private static <T> List<T> safeList(List<T> sourceList) {
        return sourceList == null ? List.of() : sourceList;
    }

    private static TagTreeWorkingPatchDTO createEmptyWorkingPatch() {
        TagTreeWorkingPatchDTO tagTreeWorkingPatchDTO = new TagTreeWorkingPatchDTO();
        tagTreeWorkingPatchDTO.setAddedCategories(new ArrayList<>());
        tagTreeWorkingPatchDTO.setUpdatedCategories(new ArrayList<>());
        tagTreeWorkingPatchDTO.setRemovedCategoryCodes(new ArrayList<>());
        tagTreeWorkingPatchDTO.setAddedTags(new ArrayList<>());
        tagTreeWorkingPatchDTO.setUpdatedTags(new ArrayList<>());
        tagTreeWorkingPatchDTO.setRemovedTagCodes(new ArrayList<>());
        return tagTreeWorkingPatchDTO;
    }
}

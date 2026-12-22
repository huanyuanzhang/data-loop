package com.deepway.adc.datamini.service.support;

import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.datamini.convert.tag.TagTreeAssembler;
import com.deepway.adc.datamini.repository.query.tag.TagCategoryPageQuery;
import com.deepway.adc.datamini.repository.query.tag.TagDefinitionPageQuery;
import com.deepway.adc.datamini.service.dto.tag.TagCategoryDTO;
import com.deepway.adc.datamini.service.dto.tag.TagDefinitionDTO;
import com.deepway.adc.datamini.service.dto.tag.TagTreeDTO;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * 单个版本快照的只读查询索引。
 */
public class TagTreeSnapshotIndex {

    private final Map<String, List<TagCategoryDTO>> directTagCategoryListByParentCodeMap = new HashMap<>();
    private final Map<String, List<TagDefinitionDTO>> directTagDefinitionListByCategoryCodeMap = new HashMap<>();
    private final Map<String, TagDefinitionDTO> tagDefinitionByCodeMap = new HashMap<>();
    private final List<TagCategoryDTO> allTagCategoryList = new ArrayList<>();

    /**
     * 将树形快照一次性转换为父目录索引和目录标签索引，后续请求不再遍历整棵树。
     */
    public TagTreeSnapshotIndex(TagTreeDTO tagTreeSnapshot) {
        indexTagTreeNodeList(tagTreeSnapshot.getTree());
        directTagCategoryListByParentCodeMap.values().forEach(tagTreeCategoryList -> tagTreeCategoryList.sort(
                Comparator.comparing(TagCategoryDTO::getSortOrder, Comparator.nullsLast(Integer::compareTo))
                        .thenComparing(TagCategoryDTO::getCategoryCode)));
        allTagCategoryList.sort(Comparator.comparing(
                        TagCategoryDTO::getLevel, Comparator.nullsLast(Integer::compareTo))
                .thenComparing(TagCategoryDTO::getSortOrder,
                        Comparator.nullsLast(Integer::compareTo))
                .thenComparing(TagCategoryDTO::getCategoryCode));
    }

    /**
     * 获取某个目录的直接子目录，调用方不能通过该结果继续递归整树。
     */
    public List<TagCategoryDTO> getDirectTagCategoryList(String parentTagCategoryCode) {
        return directTagCategoryListByParentCodeMap.getOrDefault(parentTagCategoryCode, List.of());
    }

    /** 判断目录是否存在直接下级目录，不向分页结果复制完整子树。 */
    public boolean hasChildTagCategory(String tagCategoryCode) {
        return !getDirectTagCategoryList(tagCategoryCode).isEmpty();
    }

    /** 判断版本快照是否包含指定标签，用于区分“标签不存在”和“单位为空”。 */
    public boolean containsTagDefinition(String tagDefinitionCode) {
        return tagDefinitionByCodeMap.containsKey(tagDefinitionCode);
    }

    /** 按标签编码读取单位，避免分页展示时复制和遍历完整版本树。 */
    public String getTagValueUnit(String tagDefinitionCode) {
        TagDefinitionDTO tagDefinition = tagDefinitionByCodeMap.get(tagDefinitionCode);
        return tagDefinition == null ? null : tagDefinition.getValueUnit();
    }

    /**
     * 无关键字时分页返回直接子目录；有关键字时搜索整个版本快照中的目录编码和名称。
     */
    public PageResult<TagCategoryDTO> getTagCategoryPage(TagCategoryPageQuery tagCategoryPageQuery) {
        String normalizedTagCategoryKeyword = tagCategoryPageQuery.getTagCategoryKeyword() == null
                ? null : tagCategoryPageQuery.getTagCategoryKeyword().trim().toLowerCase(Locale.ROOT);
        List<TagCategoryDTO> matchedTagCategoryList;
        if (normalizedTagCategoryKeyword == null || normalizedTagCategoryKeyword.isEmpty()) {
            matchedTagCategoryList = getDirectTagCategoryList(tagCategoryPageQuery.getParentTagCategoryCode());
        } else {
            matchedTagCategoryList = allTagCategoryList.stream()
                    .filter(tagTreeCategory -> tagTreeCategory.getCategoryCode().toLowerCase(Locale.ROOT)
                                    .contains(normalizedTagCategoryKeyword)
                            || tagTreeCategory.getCategoryName().toLowerCase(Locale.ROOT)
                                    .contains(normalizedTagCategoryKeyword))
                    .toList();
        }
        int tagCategoryPageStart = Math.min((tagCategoryPageQuery.getPageNo() - 1)
                * tagCategoryPageQuery.getPageSize(), matchedTagCategoryList.size());
        int tagCategoryPageEnd = Math.min(tagCategoryPageStart + tagCategoryPageQuery.getPageSize(),
                matchedTagCategoryList.size());
        return new PageResult<>(new ArrayList<>(matchedTagCategoryList.subList(
                tagCategoryPageStart, tagCategoryPageEnd)), (long) matchedTagCategoryList.size());
    }

    /** 在版本快照中筛选所选目录直接挂载的标签，并执行内存分页。 */
    public PageResult<TagDefinitionDTO> getTagDefinitionPage(TagDefinitionPageQuery tagDefinitionPageQuery) {
        String normalizedTagDefinitionKeyword = tagDefinitionPageQuery.getTagDefinitionKeyword() == null
                ? null : tagDefinitionPageQuery.getTagDefinitionKeyword().trim().toLowerCase(Locale.ROOT);
        List<TagDefinitionDTO> matchedTagDefinitionList = directTagDefinitionListByCategoryCodeMap
                .getOrDefault(tagDefinitionPageQuery.getTagCategoryCode(), List.of()).stream()
                .filter(tagTreeTag -> normalizedTagDefinitionKeyword == null || normalizedTagDefinitionKeyword.isEmpty()
                        || tagTreeTag.getTagCode().toLowerCase(Locale.ROOT).contains(normalizedTagDefinitionKeyword)
                        || tagTreeTag.getTagName().toLowerCase(Locale.ROOT).contains(normalizedTagDefinitionKeyword))
                // 空值表示不限制标签值类型，与当前上线表分页的查询语义保持一致。
                .filter(tagTreeTag -> tagDefinitionPageQuery.getTagValueType() == null
                        || tagDefinitionPageQuery.getTagValueType().isBlank()
                        || tagDefinitionPageQuery.getTagValueType().equals(tagTreeTag.getValueType()))
                .filter(tagTreeTag -> tagDefinitionPageQuery.getTagDefinitionStatus() == null
                        || tagDefinitionPageQuery.getTagDefinitionStatus().equals(tagTreeTag.getStatus()))
                .toList();
        int tagDefinitionPageStart = Math.min((tagDefinitionPageQuery.getPageNo() - 1)
                * tagDefinitionPageQuery.getPageSize(), matchedTagDefinitionList.size());
        int tagDefinitionPageEnd = Math.min(tagDefinitionPageStart + tagDefinitionPageQuery.getPageSize(),
                matchedTagDefinitionList.size());
        return new PageResult<>(new ArrayList<>(matchedTagDefinitionList.subList(
                tagDefinitionPageStart, tagDefinitionPageEnd)), (long) matchedTagDefinitionList.size());
    }

    /**
     * 深度遍历仅在索引创建时执行一次，同时复制标签对象，隔离缓存与编辑对象。
     */
    private void indexTagTreeNodeList(List<TagCategoryDTO> tagTreeNodeList) {
        for (TagCategoryDTO tagTreeNode : tagTreeNodeList) {
            TagCategoryDTO indexedTagCategory = TagTreeAssembler.copyNodeWithoutDescendants(tagTreeNode);
            allTagCategoryList.add(indexedTagCategory);
            directTagCategoryListByParentCodeMap.computeIfAbsent(
                            tagTreeNode.getParentCategoryCode(), unusedParentTagCategoryCode -> new ArrayList<>())
                    .add(indexedTagCategory);
            List<TagDefinitionDTO> directTagDefinitionList = tagTreeNode.getTags().stream()
                    .map(TagTreeAssembler::copyTag)
                    .sorted(Comparator.comparing(TagDefinitionDTO::getTagCode)).toList();
            directTagDefinitionListByCategoryCodeMap.put(
                    tagTreeNode.getCategoryCode(), directTagDefinitionList);
            directTagDefinitionList.forEach(tagDefinition ->
                    tagDefinitionByCodeMap.put(tagDefinition.getTagCode(), tagDefinition));
            indexTagTreeNodeList(tagTreeNode.getChildren());
        }
    }
}

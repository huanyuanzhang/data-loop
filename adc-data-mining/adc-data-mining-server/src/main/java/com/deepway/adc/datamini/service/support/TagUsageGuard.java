package com.deepway.adc.datamini.service.support;

import com.deepway.adc.datamini.convert.tag.TagTreeAssembler;
import com.deepway.adc.datamini.enums.tag.TagValueTypeEnum;
import com.deepway.adc.datamini.repository.tag.TagUsageRepository;
import com.deepway.adc.datamini.service.dto.tag.TagCategoryDTO;
import com.deepway.adc.datamini.service.dto.tag.TagDefinitionDTO;
import com.deepway.adc.datamini.service.dto.tag.TagTreeDTO;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Component;

import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeSet;

import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_CATEGORY_HAS_RESULT;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_DEFINITION_HAS_RESULT;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_VALUE_HAS_RESULT;
import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;

/**
 * 已打标标签变更保护器，三级判据全部来自 infra_tag_usage 登记表，不再查 infra_tag_result。
 *
 * <p>三级同构：目录被用过则目录不能改删，标签被用过则标签本体不能改删，选项被用过则该选项
 * 不能删或改名；没被用过的都能改删。标签编码是打标结果与版本快照之间的稳定关联键。</p>
 *
 * <p>标签名、描述、单位不参与任何一级判断——结果表每行自带 tag_name 快照，改名不会让历史结果
 * 失去解释方式；描述和单位是纯展示元数据。ENUM 追加选项也不产生差集，连登记表都不用查。</p>
 */
@Component
public class TagUsageGuard {

    /** 30133 消息里最多列出的选项个数，超出用「等」收尾，避免一次删十几个时消息长到没法看。 */
    private static final int USED_VALUE_MESSAGE_LIMIT = 5;
    private static final String USED_VALUE_MESSAGE_SEPARATOR = "、";
    private static final String USED_VALUE_MESSAGE_OVERFLOW_SUFFIX = "等";

    @Resource
    private TagUsageRepository tagUsageRepository;

    /** 校验单个标签本体是否允许修改或删除：登记表里有任意一行就算被用过。 */
    public void validateTagDefinitionCanChange(String tagDefinitionCode) {
        if (!tagUsageRepository.selectUsedTagCodes(Set.of(tagDefinitionCode)).isEmpty()) {
            throw exception(TAG_DEFINITION_HAS_RESULT);
        }
    }

    /**
     * 校验一次标签定义变更，拆成两条独立判断：本体差集只看值类型、所属目录、路径、启用状态；
     * 值差集只看 ENUM 选项少了哪些。纯追加选项时两条都不命中，一次库都不查。
     */
    public void validateTagDefinitionCanChange(TagDefinitionDTO currentTagDefinition,
                                               TagDefinitionDTO candidateTagDefinition) {
        if (currentTagDefinition == null || candidateTagDefinition == null) {
            return;
        }
        if (hasTagBodyChanged(currentTagDefinition, candidateTagDefinition)) {
            validateTagDefinitionCanChange(currentTagDefinition.getTagCode());
        }
        validateTagValuesCanChange(currentTagDefinition.getTagCode(),
                resolveRemovedEnumValues(currentTagDefinition, candidateTagDefinition));
    }

    /** 本体差集。tagPath 由目录编码派生，换目录时随之变化，列在这里是为了兜住派生字段。 */
    private boolean hasTagBodyChanged(TagDefinitionDTO publishedTagDefinition,
                                      TagDefinitionDTO candidateTagDefinition) {
        return candidateTagDefinition == null
                || !Objects.equals(publishedTagDefinition.getValueType(), candidateTagDefinition.getValueType())
                || !Objects.equals(publishedTagDefinition.getCategoryCode(), candidateTagDefinition.getCategoryCode())
                || !Objects.equals(publishedTagDefinition.getTagPath(), candidateTagDefinition.getTagPath())
                || !Objects.equals(publishedTagDefinition.getStatus(), candidateTagDefinition.getStatus());
    }

    /** 值差集：原 ENUM 选项里有、候选里没有的那些。删选项和改选项名都会落到这个集合上。 */
    private Set<String> resolveRemovedEnumValues(TagDefinitionDTO currentTagDefinition,
                                                 TagDefinitionDTO candidateTagDefinition) {
        if (currentTagDefinition == null || candidateTagDefinition == null
                || !TagValueTypeEnum.ENUM.getCode().equals(currentTagDefinition.getValueType())) {
            return Set.of();
        }
        Set<String> currentEnumValueSet = toEnumValueSet(currentTagDefinition.getValueConfig());
        if (currentEnumValueSet.isEmpty()) {
            return Set.of();
        }
        Set<String> removedEnumValueSet = new LinkedHashSet<>(currentEnumValueSet);
        removedEnumValueSet.removeAll(toEnumValueSet(candidateTagDefinition.getValueConfig()));
        return removedEnumValueSet;
    }

    /** 值级校验：被删或被改名的选项里只要有一个打过标就整体拦下，消息带上命中的选项名。 */
    private void validateTagValuesCanChange(String tagDefinitionCode, Collection<String> removedValueCollection) {
        if (removedValueCollection == null || removedValueCollection.isEmpty()) {
            return;
        }
        Set<String> usedValueCollection = tagUsageRepository.selectUsedTagValues(tagDefinitionCode, removedValueCollection);
        if (!usedValueCollection.isEmpty()) {
            throw exception(TAG_VALUE_HAS_RESULT, formatUsedValues(usedValueCollection));
        }
    }

    /**
     * 校验目录及其完整子树是否允许修改；可同时传入当前变更树和上线树中的同编码目录。
     */
    public void validateTagCategoryCanChange(TagCategoryDTO... tagTreeNodeArray) {
        Set<String> tagDefinitionCodeSet = new LinkedHashSet<>();
        for (TagCategoryDTO tagTreeNode : tagTreeNodeArray) {
            collectTagDefinitionCodes(tagTreeNode, tagDefinitionCodeSet);
        }
        if (!tagUsageRepository.selectUsedTagCodes(tagDefinitionCodeSet).isEmpty()) {
            throw exception(TAG_CATEGORY_HAS_RESULT);
        }
    }

    /**
     * 发布前检查上线树中被修改或删除的标签和目录，防止审核期间新产生的打标结果绕过编辑校验。
     *
     * <p>本体变更汇总成一次标签编码 IN 查询，值变更按标签逐个查，命中值级返回 30133 而不是笼统的 30125。</p>
     */
    public void validatePublishedTagTreeChanges(TagTreeDTO publishedTagTree,
                                                TagTreeDTO candidateTagTree) {
        Map<String, TagDefinitionDTO> publishedTagDefinitionMap = buildTagDefinitionMap(publishedTagTree);
        Map<String, TagDefinitionDTO> candidateTagDefinitionMap = buildTagDefinitionMap(candidateTagTree);
        Set<String> bodyChangedTagDefinitionCodeSet = new LinkedHashSet<>();
        Map<String, Set<String>> removedEnumValueByTagCodeMap = new LinkedHashMap<>();
        for (Map.Entry<String, TagDefinitionDTO> publishedTagDefinitionEntry
                : publishedTagDefinitionMap.entrySet()) {
            TagDefinitionDTO candidateTagDefinition = candidateTagDefinitionMap.get(
                    publishedTagDefinitionEntry.getKey());
            // 标签被整个删掉是最彻底的本体变更，直接进标签级判断，不用再拆它的选项。
            if (hasTagBodyChanged(publishedTagDefinitionEntry.getValue(), candidateTagDefinition)) {
                bodyChangedTagDefinitionCodeSet.add(publishedTagDefinitionEntry.getKey());
                continue;
            }
            Set<String> removedEnumValueSet = resolveRemovedEnumValues(
                    publishedTagDefinitionEntry.getValue(), candidateTagDefinition);
            if (!removedEnumValueSet.isEmpty()) {
                removedEnumValueByTagCodeMap.put(publishedTagDefinitionEntry.getKey(), removedEnumValueSet);
            }
        }
        // 候选树新增但登记表里已存在的编码，本质上是重新定义旧标签，同样必须阻断。
        for (String candidateTagDefinitionCode : candidateTagDefinitionMap.keySet()) {
            if (!publishedTagDefinitionMap.containsKey(candidateTagDefinitionCode)) {
                bodyChangedTagDefinitionCodeSet.add(candidateTagDefinitionCode);
            }
        }
        if (!tagUsageRepository.selectUsedTagCodes(bodyChangedTagDefinitionCodeSet).isEmpty()) {
            throw exception(TAG_DEFINITION_HAS_RESULT);
        }
        for (Map.Entry<String, Set<String>> removedEnumValueEntry : removedEnumValueByTagCodeMap.entrySet()) {
            validateTagValuesCanChange(removedEnumValueEntry.getKey(), removedEnumValueEntry.getValue());
        }

        validateChangedTagCategories(publishedTagTree, candidateTagTree);
    }

    private void validateChangedTagCategories(TagTreeDTO publishedTagTree,
                                              TagTreeDTO candidateTagTree) {
        Map<String, TagCategoryDTO> publishedTagCategoryMap = buildTagCategoryMap(publishedTagTree);
        Map<String, TagCategoryDTO> candidateTagCategoryMap = buildTagCategoryMap(candidateTagTree);
        Set<String> affectedTagDefinitionCodeSet = new LinkedHashSet<>();
        for (Map.Entry<String, TagCategoryDTO> publishedTagCategoryEntry : publishedTagCategoryMap.entrySet()) {
            TagCategoryDTO publishedTagCategory = publishedTagCategoryEntry.getValue();
            TagCategoryDTO candidateTagCategory = candidateTagCategoryMap.get(publishedTagCategoryEntry.getKey());
            if (!hasTagCategoryChanged(publishedTagCategory, candidateTagCategory,
                    publishedTagCategory.getParentCategoryCode(), candidateTagCategory == null
                            ? null : candidateTagCategory.getParentCategoryCode())) {
                continue;
            }
            // 修改上级目录会影响整棵子树的目录归属和路径，必须连同所有后代标签一起校验。
            collectTagDefinitionCodes(publishedTagCategory, affectedTagDefinitionCodeSet);
            collectTagDefinitionCodes(candidateTagCategory, affectedTagDefinitionCodeSet);
        }
        if (!tagUsageRepository.selectUsedTagCodes(affectedTagDefinitionCodeSet).isEmpty()) {
            throw exception(TAG_CATEGORY_HAS_RESULT);
        }
    }

    private Map<String, TagCategoryDTO> buildTagCategoryMap(TagTreeDTO tagTree) {
        Map<String, TagCategoryDTO> tagCategoryMap = new LinkedHashMap<>();
        for (TagCategoryDTO tagTreeNode : TagTreeAssembler.flattenNodes(tagTree)) {
            tagCategoryMap.putIfAbsent(tagTreeNode.getCategoryCode(), tagTreeNode);
        }
        return tagCategoryMap;
    }

    private Map<String, TagDefinitionDTO> buildTagDefinitionMap(TagTreeDTO tagTree) {
        Map<String, TagDefinitionDTO> tagDefinitionMap = new LinkedHashMap<>();
        for (TagDefinitionDTO tagTreeTag : TagTreeAssembler.flattenTags(tagTree)) {
            tagDefinitionMap.putIfAbsent(tagTreeTag.getTagCode(), tagTreeTag);
        }
        return tagDefinitionMap;
    }

    private Set<String> toEnumValueSet(Object valueConfig) {
        if (!(valueConfig instanceof Collection<?> valueCollection)) {
            return Set.of();
        }
        Set<String> valueSet = new LinkedHashSet<>();
        for (Object value : valueCollection) {
            if (!(value instanceof String stringValue) || stringValue.isBlank()) {
                return Set.of();
            }
            valueSet.add(stringValue);
        }
        return valueSet;
    }

    /** 命中的选项按字典序排列后截断，保证同样的输入每次报同样的消息。 */
    private String formatUsedValues(Set<String> usedValueCollection) {
        List<String> usedValueList = new ArrayList<>(new TreeSet<>(usedValueCollection));
        if (usedValueList.size() <= USED_VALUE_MESSAGE_LIMIT) {
            return String.join(USED_VALUE_MESSAGE_SEPARATOR, usedValueList);
        }
        return String.join(USED_VALUE_MESSAGE_SEPARATOR, usedValueList.subList(0, USED_VALUE_MESSAGE_LIMIT)) + USED_VALUE_MESSAGE_OVERFLOW_SUFFIX;
    }

    private boolean hasTagCategoryChanged(TagCategoryDTO publishedTagCategory,
                                          TagCategoryDTO candidateTagCategory,
                                          String publishedParentTagCategoryCode,
                                          String candidateParentTagCategoryCode) {
        return candidateTagCategory == null
                || !Objects.equals(publishedParentTagCategoryCode, candidateParentTagCategoryCode)
                || !Objects.equals(publishedTagCategory.getCategoryName(), candidateTagCategory.getCategoryName())
                || !Objects.equals(publishedTagCategory.getLevel(), candidateTagCategory.getLevel())
                || !Objects.equals(publishedTagCategory.getCategoryPath(), candidateTagCategory.getCategoryPath())
                || !Objects.equals(publishedTagCategory.getSortOrder(), candidateTagCategory.getSortOrder())
                || !Objects.equals(publishedTagCategory.getDescription(), candidateTagCategory.getDescription())
                || !Objects.equals(publishedTagCategory.getStatus(), candidateTagCategory.getStatus());
    }

    private void collectTagDefinitionCodes(TagCategoryDTO tagTreeNode,
                                           Set<String> tagDefinitionCodeSet) {
        if (tagTreeNode == null) {
            return;
        }
        for (TagDefinitionDTO tagTreeTag : tagTreeNode.getTags()) {
            if (tagTreeTag.getTagCode() != null && !tagTreeTag.getTagCode().isBlank()) {
                tagDefinitionCodeSet.add(tagTreeTag.getTagCode());
            }
        }
        for (TagCategoryDTO childTagTreeNode : tagTreeNode.getChildren()) {
            collectTagDefinitionCodes(childTagTreeNode, tagDefinitionCodeSet);
        }
    }
}

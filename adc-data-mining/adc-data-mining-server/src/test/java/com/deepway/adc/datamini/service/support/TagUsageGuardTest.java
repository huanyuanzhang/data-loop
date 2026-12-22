package com.deepway.adc.datamini.service.support;

import com.deepway.adc.datamini.convert.tag.TagTreeAssembler;
import com.deepway.adc.datamini.enums.tag.TagEnableStatusEnum;
import com.deepway.adc.datamini.repository.tag.TagUsageRepository;
import com.deepway.adc.datamini.service.dto.tag.TagCategoryDTO;
import com.deepway.adc.datamini.service.dto.tag.TagDefinitionDTO;
import com.deepway.adc.datamini.service.dto.tag.TagTreeDTO;
import com.deepway.adc.framework.common.exception.ServiceException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.lang.reflect.Field;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_CATEGORY_HAS_RESULT;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_DEFINITION_HAS_RESULT;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_VALUE_HAS_RESULT;
import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

/**
 * 已打标标签变更保护回归测试，判据来自标签使用登记表。
 */
class TagUsageGuardTest {

    private TagUsageGuard tagUsageGuard;
    private StubTagUsageRepository stubTagUsageRepository;

    @BeforeEach
    void setUp() throws Exception {
        tagUsageGuard = new TagUsageGuard();
        stubTagUsageRepository = new StubTagUsageRepository(Set.of("tag_used"),
                Map.of("tag_used", Set.of("A", "B", "C", "D", "E", "F", "G", "H")));
        setField(tagUsageGuard, "tagUsageRepository", stubTagUsageRepository);
    }

    @Test
    void shouldRejectUsedTagDefinitionChange() {
        ServiceException tagDefinitionException = assertThrows(ServiceException.class,
                () -> tagUsageGuard.validateTagDefinitionCanChange("tag_used"));

        assertEquals(TAG_DEFINITION_HAS_RESULT.getCode(), tagDefinitionException.getCode());
        assertEquals("标签已产生打标结果，不允许修改或删除", tagDefinitionException.getMessage());
    }

    @Test
    void shouldAllowUnusedTagDefinitionChange() {
        assertDoesNotThrow(() -> tagUsageGuard.validateTagDefinitionCanChange("tag_unused"));
    }

    @Test
    void shouldAllowAppendingEnumValueWithoutQueryingRegistry() {
        TagDefinitionDTO currentTagDefinition = createEnumTagDefinition(List.of("A", "B"));
        TagDefinitionDTO candidateTagDefinition = createEnumTagDefinition(List.of("A", "B", "C"));

        assertDoesNotThrow(() ->
                tagUsageGuard.validateTagDefinitionCanChange(currentTagDefinition, candidateTagDefinition));
        // 纯追加既不产生本体差集也不产生值差集，一次库都不用查。
        assertEquals(0, stubTagUsageRepository.queryCount);
    }

    @Test
    void shouldRejectRemovingUsedEnumValue() {
        TagDefinitionDTO currentTagDefinition = createEnumTagDefinition(List.of("A", "B"));
        TagDefinitionDTO candidateTagDefinition = createEnumTagDefinition(List.of("A"));

        ServiceException tagValueException = assertThrows(ServiceException.class, () ->
                tagUsageGuard.validateTagDefinitionCanChange(currentTagDefinition, candidateTagDefinition));

        assertEquals(TAG_VALUE_HAS_RESULT.getCode(), tagValueException.getCode());
        assertEquals("标签选项 B 已产生打标结果，不允许删除或修改", tagValueException.getMessage());
    }

    @Test
    void shouldAllowRemovingUnusedEnumValueFromUsedTagDefinition() {
        TagDefinitionDTO currentTagDefinition = createEnumTagDefinition(List.of("A", "未用过的选项"));
        TagDefinitionDTO candidateTagDefinition = createEnumTagDefinition(List.of("A"));

        assertDoesNotThrow(() ->
                tagUsageGuard.validateTagDefinitionCanChange(currentTagDefinition, candidateTagDefinition));
    }

    @Test
    void shouldRejectRenamingUsedEnumValue() {
        // 改名等价于删旧加新，旧选项被打过标就必须拦下来。
        TagDefinitionDTO currentTagDefinition = createEnumTagDefinition(List.of("A", "B"));
        TagDefinitionDTO candidateTagDefinition = createEnumTagDefinition(List.of("A", "B改名"));

        ServiceException tagValueException = assertThrows(ServiceException.class, () ->
                tagUsageGuard.validateTagDefinitionCanChange(currentTagDefinition, candidateTagDefinition));

        assertEquals(TAG_VALUE_HAS_RESULT.getCode(), tagValueException.getCode());
        assertEquals("标签选项 B 已产生打标结果，不允许删除或修改", tagValueException.getMessage());
    }

    @Test
    void shouldTruncateUsedValueListInMessage() {
        TagDefinitionDTO currentTagDefinition = createEnumTagDefinition(List.of("A", "B", "C", "D", "E", "F", "G", "H"));
        TagDefinitionDTO candidateTagDefinition = createEnumTagDefinition(List.of());

        ServiceException tagValueException = assertThrows(ServiceException.class, () ->
                tagUsageGuard.validateTagDefinitionCanChange(currentTagDefinition, candidateTagDefinition));

        assertEquals("标签选项 A、B、C、D、E等 已产生打标结果，不允许删除或修改", tagValueException.getMessage());
    }

    @Test
    void shouldAllowChangingTagNameDescriptionAndUnitOfUsedTagDefinition() {
        TagDefinitionDTO currentTagDefinition = createTagDefinition("tag_used", "cate_root");
        TagDefinitionDTO candidateTagDefinition = TagTreeAssembler.copyTag(currentTagDefinition);
        candidateTagDefinition.setTagName("换了个名字");
        candidateTagDefinition.setDescription("补一段描述");
        candidateTagDefinition.setValueUnit("米");

        assertDoesNotThrow(() ->
                tagUsageGuard.validateTagDefinitionCanChange(currentTagDefinition, candidateTagDefinition));
        // 标签名、描述、单位是纯展示元数据，不参与任何一级判断，所以一次库都不查。
        assertEquals(0, stubTagUsageRepository.queryCount);
    }

    @Test
    void shouldRejectOffliningUsedTagDefinition() {
        TagDefinitionDTO currentTagDefinition = createTagDefinition("tag_used", "cate_root");
        TagDefinitionDTO candidateTagDefinition = TagTreeAssembler.copyTag(currentTagDefinition);
        candidateTagDefinition.setStatus(TagEnableStatusEnum.OFFLINE.getCode());

        ServiceException tagDefinitionException = assertThrows(ServiceException.class, () ->
                tagUsageGuard.validateTagDefinitionCanChange(currentTagDefinition, candidateTagDefinition));

        assertEquals(TAG_DEFINITION_HAS_RESULT.getCode(), tagDefinitionException.getCode());
    }

    @Test
    void shouldAllowPublishingAppendedEnumValueOnUsedTag() {
        TagTreeDTO publishedTagTree = createTagTreeWithUsedEnumTag(List.of("A", "B"));
        TagTreeDTO candidateTagTree = TagTreeAssembler.deepCopy(publishedTagTree);
        candidateTagTree.getTree().get(0).getTags().get(0).setValueConfig(List.of("A", "B", "C"));

        assertDoesNotThrow(() ->
                tagUsageGuard.validatePublishedTagTreeChanges(publishedTagTree, candidateTagTree));
    }

    @Test
    void shouldRejectPublishingRemovedUsedEnumValue() {
        TagTreeDTO publishedTagTree = createTagTreeWithUsedEnumTag(List.of("A", "B"));
        TagTreeDTO candidateTagTree = TagTreeAssembler.deepCopy(publishedTagTree);
        candidateTagTree.getTree().get(0).getTags().get(0).setValueConfig(List.of("A"));

        ServiceException tagValueException = assertThrows(ServiceException.class, () ->
                tagUsageGuard.validatePublishedTagTreeChanges(publishedTagTree, candidateTagTree));

        assertEquals(TAG_VALUE_HAS_RESULT.getCode(), tagValueException.getCode());
        assertEquals("标签选项 B 已产生打标结果，不允许删除或修改", tagValueException.getMessage());
    }

    @Test
    void shouldAllowPublishingRenamedUsedTag() {
        TagTreeDTO publishedTagTree = createTagTreeWithUsedTag();
        TagTreeDTO candidateTagTree = TagTreeAssembler.deepCopy(publishedTagTree);
        candidateTagTree.getTree().get(0).getTags().get(0).setTagName("已修改标签");

        assertDoesNotThrow(() ->
                tagUsageGuard.validatePublishedTagTreeChanges(publishedTagTree, candidateTagTree));
    }

    @Test
    void shouldRejectPublishingOfflinedUsedTag() {
        TagTreeDTO publishedTagTree = createTagTreeWithUsedTag();
        TagTreeDTO candidateTagTree = TagTreeAssembler.deepCopy(publishedTagTree);
        candidateTagTree.getTree().get(0).getTags().get(0).setStatus(TagEnableStatusEnum.OFFLINE.getCode());

        ServiceException tagDefinitionException = assertThrows(ServiceException.class, () ->
                tagUsageGuard.validatePublishedTagTreeChanges(publishedTagTree, candidateTagTree));

        assertEquals(TAG_DEFINITION_HAS_RESULT.getCode(), tagDefinitionException.getCode());
        assertEquals("标签已产生打标结果，不允许修改或删除", tagDefinitionException.getMessage());
    }

    @Test
    void shouldRejectAncestorCategoryChangeWhenDescendantTagWasUsed() {
        TagCategoryDTO rootTagCategory = createTagCategory("", "cate_root");
        TagCategoryDTO childTagCategory = createTagCategory("cate_root", "cate_child");
        childTagCategory.getTags().add(createTagDefinition("tag_used", "cate_child"));
        rootTagCategory.getChildren().add(childTagCategory);

        ServiceException tagCategoryException = assertThrows(ServiceException.class,
                () -> tagUsageGuard.validateTagCategoryCanChange(rootTagCategory));

        assertEquals(TAG_CATEGORY_HAS_RESULT.getCode(), tagCategoryException.getCode());
        assertEquals("目录或其下级目录存在已产生打标结果的标签，不允许修改或删除",
                tagCategoryException.getMessage());
    }

    @Test
    void shouldAllowEmptyCategoryChange() {
        // 只允许删空目录，空目录子树下没有标签，判据集合为空，登记表里查不出任何东西。
        TagCategoryDTO emptyTagCategory = createTagCategory("", "cate_empty");

        assertDoesNotThrow(() -> tagUsageGuard.validateTagCategoryCanChange(emptyTagCategory));
    }

    @Test
    void shouldSkipQueryWhenCodeSetIsEmpty() {
        // 真实 Repository：空集合直接返回，连 mapper 都不碰，所以 mapper 为 null 也不会 NPE。
        // 目录删除走的正是这条路径——空目录子树下没有标签，一条 SQL 都不该发。
        assertEquals(Set.of(), new TagUsageRepository().selectUsedTagCodes(Set.of()));
        assertEquals(Set.of(), new TagUsageRepository().selectUsedTagValues("tag_used", Set.of()));
    }

    @Test
    void shouldRejectPublishingModifiedAncestorCategory() {
        TagTreeDTO publishedTagTree = createTagTreeWithUsedTag();
        TagTreeDTO candidateTagTree = TagTreeAssembler.deepCopy(publishedTagTree);
        candidateTagTree.getTree().get(0).setCategoryName("已修改目录");

        ServiceException tagCategoryException = assertThrows(ServiceException.class, () ->
                tagUsageGuard.validatePublishedTagTreeChanges(publishedTagTree, candidateTagTree));

        assertEquals(TAG_CATEGORY_HAS_RESULT.getCode(), tagCategoryException.getCode());
    }

    @Test
    void shouldRejectPublishingModifiedRootWhenUsedTagIsInGrandchildCategory() {
        TagCategoryDTO rootTagCategory = createTagCategory("", "cate_root");
        TagCategoryDTO childTagCategory = createTagCategory("cate_root", "cate_child");
        TagCategoryDTO grandchildTagCategory = createTagCategory("cate_child", "cate_grandchild");
        grandchildTagCategory.getTags().add(createTagDefinition("tag_used", "cate_grandchild"));
        childTagCategory.getChildren().add(grandchildTagCategory);
        rootTagCategory.getChildren().add(childTagCategory);
        TagTreeDTO publishedTagTree = new TagTreeDTO();
        publishedTagTree.setTree(new ArrayList<>(List.of(rootTagCategory)));
        TagTreeDTO candidateTagTree = TagTreeAssembler.deepCopy(publishedTagTree);
        candidateTagTree.getTree().get(0).setCategoryName("changed");

        assertThrows(ServiceException.class,
                () -> tagUsageGuard.validatePublishedTagTreeChanges(publishedTagTree, candidateTagTree));
    }

    @Test
    void shouldAllowAddingUnusedTagWithoutChangingUsedDefinitionOrCategory() {
        TagTreeDTO publishedTagTree = createTagTreeWithUsedTag();
        TagTreeDTO candidateTagTree = TagTreeAssembler.deepCopy(publishedTagTree);
        candidateTagTree.getTree().get(0).getTags().add(
                createTagDefinition("tag_unused", "cate_root"));

        assertDoesNotThrow(() ->
                tagUsageGuard.validatePublishedTagTreeChanges(publishedTagTree, candidateTagTree));
    }

    @Test
    void shouldRejectRecreatingHistoricallyUsedTagCode() {
        TagTreeDTO publishedTagTree = new TagTreeDTO();
        publishedTagTree.setTree(new ArrayList<>());
        TagTreeDTO candidateTagTree = createTagTreeWithUsedTag();

        ServiceException tagDefinitionException = assertThrows(ServiceException.class, () ->
                tagUsageGuard.validatePublishedTagTreeChanges(publishedTagTree, candidateTagTree));

        assertEquals(TAG_DEFINITION_HAS_RESULT.getCode(), tagDefinitionException.getCode());
        assertEquals("标签已产生打标结果，不允许修改或删除", tagDefinitionException.getMessage());
    }

    private TagTreeDTO createTagTreeWithUsedTag() {
        TagCategoryDTO rootTagCategory = createTagCategory("", "cate_root");
        rootTagCategory.getTags().add(createTagDefinition("tag_used", "cate_root"));
        TagTreeDTO tagTree = new TagTreeDTO();
        tagTree.setTree(new ArrayList<>(List.of(rootTagCategory)));
        return tagTree;
    }

    private TagTreeDTO createTagTreeWithUsedEnumTag(List<String> enumValueList) {
        TagCategoryDTO rootTagCategory = createTagCategory("", "cate_root");
        rootTagCategory.getTags().add(createEnumTagDefinition(enumValueList));
        TagTreeDTO tagTree = new TagTreeDTO();
        tagTree.setTree(new ArrayList<>(List.of(rootTagCategory)));
        return tagTree;
    }

    private TagDefinitionDTO createEnumTagDefinition(List<String> enumValueList) {
        TagDefinitionDTO tagTreeTag = createTagDefinition("tag_used", "cate_root");
        tagTreeTag.setValueType("ENUM");
        tagTreeTag.setValueConfig(enumValueList);
        return tagTreeTag;
    }

    private TagCategoryDTO createTagCategory(String parentTagCategoryCode, String tagCategoryCode) {
        TagCategoryDTO tagTreeNode = new TagCategoryDTO();
        tagTreeNode.setParentCategoryCode(parentTagCategoryCode);
        tagTreeNode.setCategoryCode(tagCategoryCode);
        tagTreeNode.setCategoryName(tagCategoryCode);
        tagTreeNode.setLevel(parentTagCategoryCode.isEmpty() ? 1 : 2);
        tagTreeNode.setCategoryPath(tagCategoryCode);
        tagTreeNode.setSortOrder(0);
        tagTreeNode.setStatus(1);
        tagTreeNode.setChildren(new ArrayList<>());
        tagTreeNode.setTags(new ArrayList<>());
        return tagTreeNode;
    }

    private TagDefinitionDTO createTagDefinition(String tagDefinitionCode,
                                                  String tagCategoryCode) {
        TagDefinitionDTO tagTreeTag = new TagDefinitionDTO();
        tagTreeTag.setTagCode(tagDefinitionCode);
        tagTreeTag.setTagName(tagDefinitionCode);
        tagTreeTag.setCategoryCode(tagCategoryCode);
        tagTreeTag.setTagPath(tagCategoryCode + "." + tagDefinitionCode);
        tagTreeTag.setValueType("BOOL");
        tagTreeTag.setStatus(1);
        return tagTreeTag;
    }

    private void setField(Object targetObject, String fieldName, Object fieldValue) throws Exception {
        Field field = targetObject.getClass().getDeclaredField(fieldName);
        field.setAccessible(true);
        field.set(targetObject, fieldValue);
    }

    /** 登记表桩：tag_used 被打过标，且它的 A 到 H 八个选项全部被打过标。 */
    private static final class StubTagUsageRepository extends TagUsageRepository {

        private final Set<String> usedTagDefinitionCodeSet;
        private final Map<String, Set<String>> usedTagValueByTagCodeMap;
        private int queryCount;

        private StubTagUsageRepository(Set<String> usedTagDefinitionCodeSet,
                                       Map<String, Set<String>> usedTagValueByTagCodeMap) {
            this.usedTagDefinitionCodeSet = usedTagDefinitionCodeSet;
            this.usedTagValueByTagCodeMap = usedTagValueByTagCodeMap;
        }

        @Override
        public Set<String> selectUsedTagCodes(Collection<String> tagDefinitionCodeCollection) {
            queryCount++;
            Set<String> usedTagCodeSet = new LinkedHashSet<>();
            for (String tagDefinitionCode : tagDefinitionCodeCollection) {
                if (usedTagDefinitionCodeSet.contains(tagDefinitionCode)) {
                    usedTagCodeSet.add(tagDefinitionCode);
                }
            }
            return usedTagCodeSet;
        }

        @Override
        public Set<String> selectUsedTagValues(String tagDefinitionCode, Collection<String> tagValueCollection) {
            queryCount++;
            Set<String> usedTagValueSet = usedTagValueByTagCodeMap.getOrDefault(tagDefinitionCode, Set.of());
            Set<String> hitTagValueSet = new LinkedHashSet<>();
            for (String tagValue : tagValueCollection) {
                if (usedTagValueSet.contains(tagValue)) {
                    hitTagValueSet.add(tagValue);
                }
            }
            return hitTagValueSet;
        }
    }
}

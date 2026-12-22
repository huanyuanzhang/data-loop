package com.deepway.adc.datamini.service.impl;

import com.deepway.adc.datamini.controller.vo.tag.TagCategorySaveReqVO;
import com.deepway.adc.datamini.controller.vo.tag.TagDefinitionSaveReqVO;
import com.deepway.adc.datamini.dal.dataobject.tag.TagTreeVersionDO;
import com.deepway.adc.datamini.enums.tag.TagSaveModeEnum;
import com.deepway.adc.datamini.service.dto.tag.TagCategoryDTO;
import com.deepway.adc.datamini.service.dto.tag.TagDefinitionDTO;
import com.deepway.adc.datamini.service.dto.tag.TagTreeDTO;
import com.deepway.adc.datamini.service.support.TagDraftManager;
import com.deepway.adc.datamini.service.support.TagUsageGuard;
import org.junit.jupiter.api.Test;

import java.lang.reflect.Field;
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

/**
 * 当前标签树编码唯一性回归测试。
 */
class TagCodeUniquenessServiceTest {

    @Test
    void shouldRejectTagCategoryCodeExistingInActiveTreeWhenEditableDraftIsStale() throws Exception {
        TagCategoryServiceImpl tagCategoryService = new TagCategoryServiceImpl();
        setField(tagCategoryService, "tagDraftManager", createStaleDraftManager());
        TagCategorySaveReqVO tagCategorySaveReqVO = new TagCategorySaveReqVO();
        tagCategorySaveReqVO.setSaveMode(TagSaveModeEnum.CREATE.getCode());
        tagCategorySaveReqVO.setParentCategoryCode("");
        tagCategorySaveReqVO.setCategoryCode("cate_road");
        tagCategorySaveReqVO.setCategoryName("道路");

        RuntimeException runtimeException = assertThrows(
                RuntimeException.class, () -> tagCategoryService.saveCategory(tagCategorySaveReqVO));

        assertEquals("标签目录编码已存在", runtimeException.getMessage());
    }

    @Test
    void shouldRejectTagDefinitionCodeExistingInActiveTreeWhenEditableDraftIsStale() throws Exception {
        TagDefinitionServiceImpl tagDefinitionService = new TagDefinitionServiceImpl();
        setField(tagDefinitionService, "tagDraftManager", createStaleDraftManager());
        TagDefinitionSaveReqVO tagDefinitionSaveReqVO = new TagDefinitionSaveReqVO();
        tagDefinitionSaveReqVO.setSaveMode(TagSaveModeEnum.CREATE.getCode());
        tagDefinitionSaveReqVO.setTagCode("tag_road_type");
        tagDefinitionSaveReqVO.setTagName("道路类型");
        tagDefinitionSaveReqVO.setCategoryCode("cate_road");
        tagDefinitionSaveReqVO.setValueType("BOOL");

        RuntimeException runtimeException = assertThrows(
                RuntimeException.class, () -> tagDefinitionService.saveDefinition(tagDefinitionSaveReqVO));

        assertEquals("标签编码已存在", runtimeException.getMessage());
    }

    @Test
    void shouldRejectCreateWhenTagCategoryCodeExistsInEditableDraft() throws Exception {
        TagCategoryDTO existingTagTreeNode = createTagTreeNode("cate_road", "道路");
        TagCategoryServiceImpl tagCategoryService = new TagCategoryServiceImpl();
        setField(tagCategoryService, "tagDraftManager",
                new StubTagDraftManager(createTagTree(List.of(existingTagTreeNode)), createTagTree(List.of())));
        TagCategorySaveReqVO tagCategorySaveReqVO = new TagCategorySaveReqVO();
        tagCategorySaveReqVO.setSaveMode(TagSaveModeEnum.CREATE.getCode());
        tagCategorySaveReqVO.setParentCategoryCode("");
        tagCategorySaveReqVO.setCategoryCode("cate_road");
        tagCategorySaveReqVO.setCategoryName("重复道路目录");

        RuntimeException runtimeException = assertThrows(
                RuntimeException.class, () -> tagCategoryService.saveCategory(tagCategorySaveReqVO));

        assertEquals("标签目录编码已存在", runtimeException.getMessage());
        assertEquals("道路", existingTagTreeNode.getCategoryName());
    }

    @Test
    void shouldRejectUpdateWhenTagDefinitionCodeDoesNotExist() throws Exception {
        TagDefinitionServiceImpl tagDefinitionService = new TagDefinitionServiceImpl();
        setField(tagDefinitionService, "tagDraftManager",
                new StubTagDraftManager(createTagTree(List.of()), createTagTree(List.of())));
        TagDefinitionSaveReqVO tagDefinitionSaveReqVO = new TagDefinitionSaveReqVO();
        tagDefinitionSaveReqVO.setSaveMode(TagSaveModeEnum.UPDATE.getCode());
        tagDefinitionSaveReqVO.setTagCode("tag_missing");

        RuntimeException runtimeException = assertThrows(
                RuntimeException.class, () -> tagDefinitionService.saveDefinition(tagDefinitionSaveReqVO));

        assertEquals("标签定义不存在", runtimeException.getMessage());
    }

    @Test
    void shouldUpdateTagCategoryByCode() throws Exception {
        TagCategoryDTO existingTagTreeNode = createTagTreeNode("cate_road", "道路");
        TagCategoryServiceImpl tagCategoryService = new TagCategoryServiceImpl();
        setField(tagCategoryService, "tagDraftManager",
                new StubTagDraftManager(createTagTree(List.of(existingTagTreeNode)), createTagTree(List.of())));
        setField(tagCategoryService, "tagUsageGuard", new NoOpTagUsageGuard());
        TagCategorySaveReqVO tagCategorySaveReqVO = new TagCategorySaveReqVO();
        tagCategorySaveReqVO.setSaveMode(TagSaveModeEnum.UPDATE.getCode());
        tagCategorySaveReqVO.setParentCategoryCode("");
        tagCategorySaveReqVO.setCategoryCode("cate_road");
        tagCategorySaveReqVO.setCategoryName("道路目录");

        String savedTagCategoryCode = tagCategoryService.saveCategory(tagCategorySaveReqVO);

        assertEquals("cate_road", savedTagCategoryCode);
        assertEquals("道路目录", existingTagTreeNode.getCategoryName());
    }

    private StubTagDraftManager createStaleDraftManager() {
        TagTreeDTO editableTagTree = createTagTree(List.of());
        TagDefinitionDTO publishedTagTreeTag = new TagDefinitionDTO();
        publishedTagTreeTag.setTagCode("tag_road_type");
        publishedTagTreeTag.setTagName("道路类型");
        publishedTagTreeTag.setCategoryCode("cate_road");
        TagCategoryDTO publishedTagTreeNode = new TagCategoryDTO();
        publishedTagTreeNode.setParentCategoryCode("");
        publishedTagTreeNode.setCategoryCode("cate_road");
        publishedTagTreeNode.setCategoryName("道路");
        publishedTagTreeNode.setChildren(new ArrayList<>());
        publishedTagTreeNode.setTags(new ArrayList<>(List.of(publishedTagTreeTag)));
        TagTreeDTO activeTagTree = createTagTree(List.of(publishedTagTreeNode));
        return new StubTagDraftManager(editableTagTree, activeTagTree);
    }

    private TagTreeDTO createTagTree(List<TagCategoryDTO> tagTreeNodeList) {
        TagTreeDTO tagTree = new TagTreeDTO();
        tagTree.setTree(new ArrayList<>(tagTreeNodeList));
        return tagTree;
    }

    private TagCategoryDTO createTagTreeNode(String tagCategoryCode, String tagCategoryName) {
        TagCategoryDTO tagTreeNode = new TagCategoryDTO();
        tagTreeNode.setParentCategoryCode("");
        tagTreeNode.setCategoryCode(tagCategoryCode);
        tagTreeNode.setCategoryName(tagCategoryName);
        tagTreeNode.setChildren(new ArrayList<>());
        tagTreeNode.setTags(new ArrayList<>());
        return tagTreeNode;
    }

    private void setField(Object targetObject, String fieldName, Object fieldValue) throws Exception {
        Field field = targetObject.getClass().getDeclaredField(fieldName);
        field.setAccessible(true);
        field.set(targetObject, fieldValue);
    }

    private static final class StubTagDraftManager extends TagDraftManager {

        private final DraftContext editableDraftContext;
        private final TagTreeDTO activeTagTree;

        private StubTagDraftManager(TagTreeDTO editableTagTree, TagTreeDTO activeTagTree) {
            TagTreeVersionDO editableTagTreeVersion = new TagTreeVersionDO();
            editableTagTreeVersion.setVersionCode("v1.1.0");
            this.editableDraftContext = new DraftContext(editableTagTreeVersion, editableTagTree);
            this.activeTagTree = activeTagTree;
        }

        @Override
        public synchronized DraftContext getOrCreateEditableDraft() {
            return editableDraftContext;
        }

        @Override
        public TagTreeDTO getActiveTree() {
            return activeTagTree;
        }

        @Override
        public void saveDraft(TagTreeVersionDO tagTreeVersion, TagTreeDTO tagTree) {
            // Service 单元测试只验证保存分支，不访问版本持久化依赖。
        }
    }

    private static final class NoOpTagUsageGuard extends TagUsageGuard {

        @Override
        public void validateTagCategoryCanChange(TagCategoryDTO... tagTreeNodeArray) {
            // 当前用例不验证打标结果保护规则。
        }
    }
}

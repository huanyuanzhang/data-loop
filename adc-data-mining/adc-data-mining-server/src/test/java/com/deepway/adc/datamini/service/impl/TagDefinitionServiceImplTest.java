package com.deepway.adc.datamini.service.impl;

import com.deepway.adc.framework.common.exception.ServiceException;
import com.deepway.adc.datamini.controller.vo.tag.TagDefinitionSaveReqVO;
import com.deepway.adc.datamini.dal.dataobject.tag.TagTreeVersionDO;
import com.deepway.adc.datamini.enums.tag.TagEnableStatusEnum;
import com.deepway.adc.datamini.service.dto.tag.TagCategoryDTO;
import com.deepway.adc.datamini.service.dto.tag.TagDefinitionDTO;
import com.deepway.adc.datamini.service.dto.tag.TagTreeDTO;
import com.deepway.adc.datamini.enums.tag.TagSaveModeEnum;
import com.deepway.adc.datamini.enums.tag.TagValueTypeEnum;
import com.deepway.adc.datamini.service.support.TagDraftManager;
import com.deepway.adc.datamini.service.support.TagUsageGuard;
import org.junit.jupiter.api.Test;

import java.lang.reflect.Field;
import java.util.ArrayList;
import java.util.List;

import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_STATUS_INVALID;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

/** 标签定义保存状态回归测试。 */
class TagDefinitionServiceImplTest {

    @Test
    void shouldPreserveExistingStatusWhenUpdateStatusIsAbsent() throws Exception {
        TagDefinitionDTO existingTagDefinition = createExistingTagDefinition();
        StubTagDraftManager tagDraftManager = new StubTagDraftManager(createTagTree(existingTagDefinition));
        TagDefinitionServiceImpl tagDefinitionService = createTagDefinitionService(tagDraftManager);

        tagDefinitionService.saveDefinition(createUpdateRequest(null));

        assertEquals(TagEnableStatusEnum.OFFLINE.getCode(), existingTagDefinition.getStatus());
        assertEquals(TagEnableStatusEnum.OFFLINE.getCode(),
                tagDraftManager.savedTagTree.getTree().get(0).getTags().get(0).getStatus());
    }

    @Test
    void shouldRejectInvalidTagDefinitionStatus() throws Exception {
        TagDefinitionServiceImpl tagDefinitionService = createTagDefinitionService(
                new StubTagDraftManager(createTagTree(createExistingTagDefinition())));

        ServiceException tagStatusException = assertThrows(ServiceException.class,
                () -> tagDefinitionService.saveDefinition(createUpdateRequest(99)));
        assertEquals(TAG_STATUS_INVALID.getCode(), tagStatusException.getCode());
    }

    /**
     * 前端只提交五个必填字段时，其余字段沿用快照原值，不能被当成清空处理。
     */
    @Test
    void shouldPreserveAbsentOptionalFieldsOnUpdate() throws Exception {
        TagDefinitionDTO existingTagDefinition = createExistingEnumTagDefinition();
        StubTagDraftManager tagDraftManager = new StubTagDraftManager(createTagTree(existingTagDefinition));
        TagDefinitionServiceImpl tagDefinitionService = createTagDefinitionService(tagDraftManager);

        tagDefinitionService.saveDefinition(createEnumUpdateRequestWithoutOptionalFields());

        TagDefinitionDTO savedTagDefinition = tagDraftManager.savedTagTree.getTree().get(0).getTags().get(0);
        assertEquals("原有描述", savedTagDefinition.getDescription());
        assertEquals("米", savedTagDefinition.getValueUnit());
        assertEquals(List.of("A", "B"), savedTagDefinition.getValueConfig());
        assertEquals(TagEnableStatusEnum.ENABLED.getCode(), savedTagDefinition.getStatus());
    }

    /**
     * 显式传空串才是清空语义，与「字段未提交」必须区分开。
     */
    @Test
    void shouldClearDescriptionWhenUpdatePassesEmptyString() throws Exception {
        TagDefinitionDTO existingTagDefinition = createExistingEnumTagDefinition();
        StubTagDraftManager tagDraftManager = new StubTagDraftManager(createTagTree(existingTagDefinition));
        TagDefinitionServiceImpl tagDefinitionService = createTagDefinitionService(tagDraftManager);
        TagDefinitionSaveReqVO tagDefinitionSaveReqVO = createEnumUpdateRequestWithoutOptionalFields();
        tagDefinitionSaveReqVO.setDescription("");

        tagDefinitionService.saveDefinition(tagDefinitionSaveReqVO);

        assertEquals("", tagDraftManager.savedTagTree.getTree().get(0).getTags().get(0).getDescription());
    }

    private TagDefinitionServiceImpl createTagDefinitionService(StubTagDraftManager tagDraftManager)
            throws Exception {
        TagDefinitionServiceImpl tagDefinitionService = new TagDefinitionServiceImpl();
        setField(tagDefinitionService, "tagDraftManager", tagDraftManager);
        setField(tagDefinitionService, "tagUsageGuard", new StubTagUsageGuard());
        return tagDefinitionService;
    }

    private TagDefinitionSaveReqVO createUpdateRequest(Integer tagDefinitionStatus) {
        TagDefinitionSaveReqVO tagDefinitionSaveReqVO = new TagDefinitionSaveReqVO();
        tagDefinitionSaveReqVO.setSaveMode(TagSaveModeEnum.UPDATE.getCode());
        tagDefinitionSaveReqVO.setTagCode("tag_test");
        tagDefinitionSaveReqVO.setTagName("测试标签修改");
        tagDefinitionSaveReqVO.setCategoryCode("cate_test");
        tagDefinitionSaveReqVO.setValueType(TagValueTypeEnum.STRING.getCode());
        tagDefinitionSaveReqVO.setStatus(tagDefinitionStatus);
        return tagDefinitionSaveReqVO;
    }

    private TagDefinitionDTO createExistingTagDefinition() {
        TagDefinitionDTO tagTreeTag = new TagDefinitionDTO();
        tagTreeTag.setTagCode("tag_test");
        tagTreeTag.setTagName("测试标签");
        tagTreeTag.setCategoryCode("cate_test");
        tagTreeTag.setValueType(TagValueTypeEnum.STRING.getCode());
        tagTreeTag.setStatus(TagEnableStatusEnum.OFFLINE.getCode());
        return tagTreeTag;
    }

    private TagDefinitionDTO createExistingEnumTagDefinition() {
        TagDefinitionDTO tagTreeTag = new TagDefinitionDTO();
        tagTreeTag.setTagCode("tag_test");
        tagTreeTag.setTagName("测试标签");
        tagTreeTag.setCategoryCode("cate_test");
        tagTreeTag.setValueType(TagValueTypeEnum.ENUM.getCode());
        tagTreeTag.setValueConfig(new ArrayList<>(List.of("A", "B")));
        tagTreeTag.setValueUnit("米");
        tagTreeTag.setDescription("原有描述");
        tagTreeTag.setStatus(TagEnableStatusEnum.ENABLED.getCode());
        return tagTreeTag;
    }

    /** 只带五个必填字段的修改请求，正是前端不动前提下最容易出现 30125 的报文形态。 */
    private TagDefinitionSaveReqVO createEnumUpdateRequestWithoutOptionalFields() {
        TagDefinitionSaveReqVO tagDefinitionSaveReqVO = new TagDefinitionSaveReqVO();
        tagDefinitionSaveReqVO.setSaveMode(TagSaveModeEnum.UPDATE.getCode());
        tagDefinitionSaveReqVO.setTagCode("tag_test");
        tagDefinitionSaveReqVO.setTagName("测试标签修改");
        tagDefinitionSaveReqVO.setCategoryCode("cate_test");
        tagDefinitionSaveReqVO.setValueType(TagValueTypeEnum.ENUM.getCode());
        return tagDefinitionSaveReqVO;
    }

    private TagTreeDTO createTagTree(TagDefinitionDTO tagTreeTag) {
        TagCategoryDTO tagTreeNode = new TagCategoryDTO();
        tagTreeNode.setCategoryCode("cate_test");
        tagTreeNode.setParentCategoryCode("");
        tagTreeNode.setChildren(new ArrayList<>());
        tagTreeNode.setTags(new ArrayList<>(List.of(tagTreeTag)));
        TagTreeDTO tagTree = new TagTreeDTO();
        tagTree.setTree(new ArrayList<>(List.of(tagTreeNode)));
        return tagTree;
    }

    private void setField(Object targetObject, String fieldName, Object fieldValue) throws Exception {
        Field field = targetObject.getClass().getDeclaredField(fieldName);
        field.setAccessible(true);
        field.set(targetObject, fieldValue);
    }

    private static final class StubTagDraftManager extends TagDraftManager {

        private final TagTreeDTO editableTagTree;
        private TagTreeDTO savedTagTree;

        private StubTagDraftManager(TagTreeDTO editableTagTree) {
            this.editableTagTree = editableTagTree;
        }

        @Override
        public DraftContext getOrCreateEditableDraft() {
            return new DraftContext(new TagTreeVersionDO(), editableTagTree);
        }

        @Override
        public void saveDraft(TagTreeVersionDO tagTreeVersion, TagTreeDTO tagTree) {
            savedTagTree = tagTree;
        }
    }

    private static final class StubTagUsageGuard extends TagUsageGuard {

        @Override
        public void validateTagDefinitionCanChange(String tagDefinitionCode) {
            // 本测试只验证标签定义状态，不访问打标结果表。
        }

        @Override
        public void validateTagDefinitionCanChange(TagDefinitionDTO currentTagDefinition,
                                                   TagDefinitionDTO candidateTagDefinition) {
            // 本测试只验证标签定义状态，不访问打标结果表。
        }
    }
}

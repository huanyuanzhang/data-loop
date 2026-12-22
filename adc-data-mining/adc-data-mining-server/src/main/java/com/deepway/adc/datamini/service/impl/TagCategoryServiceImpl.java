package com.deepway.adc.datamini.service.impl;

import com.deepway.adc.datamini.controller.vo.tag.TagCategorySaveReqVO;
import com.deepway.adc.datamini.service.TagCategoryService;
import com.deepway.adc.datamini.service.dto.tag.TagCategoryDTO;
import com.deepway.adc.datamini.service.dto.tag.TagTreeDTO;
import com.deepway.adc.datamini.convert.tag.TagTreeAssembler;
import com.deepway.adc.datamini.enums.tag.TagEnableStatusEnum;
import com.deepway.adc.datamini.enums.tag.TagSaveModeEnum;
import com.deepway.adc.datamini.service.support.TagDraftManager;
import com.deepway.adc.datamini.service.support.TagUsageGuard;
import com.mzt.logapi.starter.annotation.LogRecord;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.validation.annotation.Validated;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;
import static com.deepway.adc.framework.security.core.util.SecurityFrameworkUtils.getLoginUserNickname;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_CATEGORY_CODE_DUPLICATE;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_CATEGORY_HAS_TAG;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_CATEGORY_NOT_EMPTY;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_CATEGORY_NOT_EXISTS;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_CATEGORY_PARENT_INVALID;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_CATEGORY_PARENT_NOT_EXISTS;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_SAVE_MODE_INVALID;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_STATUS_INVALID;
import static com.deepway.adc.datamini.enums.LogRecordConstants.TAG_CATEGORY_CHANGE_STATUS_SUB_TYPE;
import static com.deepway.adc.datamini.enums.LogRecordConstants.TAG_CATEGORY_CHANGE_STATUS_SUCCESS;
import static com.deepway.adc.datamini.enums.LogRecordConstants.TAG_CATEGORY_DELETE_SUB_TYPE;
import static com.deepway.adc.datamini.enums.LogRecordConstants.TAG_CATEGORY_DELETE_SUCCESS;
import static com.deepway.adc.datamini.enums.LogRecordConstants.TAG_CATEGORY_SAVE_SUB_TYPE;
import static com.deepway.adc.datamini.enums.LogRecordConstants.TAG_CATEGORY_SAVE_SUCCESS;
import static com.deepway.adc.datamini.enums.LogRecordConstants.TAG_CATEGORY_TYPE;

/**
 * 标签目录 Service 实现。
 *
 * <p>目录编辑只更新标签树版本快照；只有版本审核通过时，快照才会投影到
 * {@code infra_tag_category} 当前发布表。</p>
 */
@Service
@Validated
public class TagCategoryServiceImpl implements TagCategoryService {

    @Resource
    private TagDraftManager tagDraftManager;
    @Resource
    private TagUsageGuard tagUsageGuard;

    /**
     * 按显式保存模式新增或修改目录，防止重复新增请求误改已有目录。
     */
    @Override
    @LogRecord(type = TAG_CATEGORY_TYPE, subType = TAG_CATEGORY_SAVE_SUB_TYPE, bizNo = "{{#_ret}}", success = TAG_CATEGORY_SAVE_SUCCESS)
    @Transactional(rollbackFor = Exception.class)
    public String saveCategory(TagCategorySaveReqVO tagCategorySaveReqVO) {
        TagSaveModeEnum tagSaveMode = TagSaveModeEnum.valueOfCode(tagCategorySaveReqVO.getSaveMode());
        if (tagSaveMode == null) {
            throw exception(TAG_SAVE_MODE_INVALID);
        }
        TagDraftManager.DraftContext tagDraftContext = tagDraftManager.getOrCreateEditableDraft();
        TagCategoryDTO existingTagTreeNode = TagTreeAssembler.findNodeByCode(
                tagDraftContext.tagTree(), tagCategorySaveReqVO.getCategoryCode());
        if (TagSaveModeEnum.CREATE.equals(tagSaveMode)) {
            if (existingTagTreeNode != null) {
                throw exception(TAG_CATEGORY_CODE_DUPLICATE);
            }
            createTagCategory(tagCategorySaveReqVO, tagDraftContext);
            return tagCategorySaveReqVO.getCategoryCode();
        }
        if (existingTagTreeNode == null) {
            throw exception(TAG_CATEGORY_NOT_EXISTS);
        }
        updateTagCategory(tagCategorySaveReqVO, tagDraftContext, existingTagTreeNode);
        return tagCategorySaveReqVO.getCategoryCode();
    }

    /**
     * 新增目录时校验业务编码唯一性，并执行“父目录已有标签则不能挂目录”的互斥规则。
     */
    private void createTagCategory(TagCategorySaveReqVO tagCategorySaveReqVO,
                                   TagDraftManager.DraftContext tagDraftContext) {
        TagTreeDTO tagTree = tagDraftContext.tagTree();
        // 旧草稿可能早于当前上线版本创建，新增时还需校验当前上线树，避免复用已发布目录编码。
        validateTagCategoryCodeUnique(tagDraftManager.getActiveTree(), tagCategorySaveReqVO.getCategoryCode());
        TagCategoryDTO parentTagTreeNode = getParentTagTreeNode(
                tagTree, tagCategorySaveReqVO.getParentCategoryCode());
        // 叶子目录只能选择挂标签或挂下级目录，不能同时存在两种子节点。
        if (parentTagTreeNode != null && !parentTagTreeNode.getTags().isEmpty()) {
            throw exception(TAG_CATEGORY_HAS_TAG);
        }
        TagCategoryDTO tagTreeNode = new TagCategoryDTO();
        tagTreeNode.setChildren(new ArrayList<>());
        tagTreeNode.setTags(new ArrayList<>());
        tagTreeNode.setParentCategoryCode(normalizeParentTagCategoryCode(
                tagCategorySaveReqVO.getParentCategoryCode()));
        tagTreeNode.setCategoryCode(tagCategorySaveReqVO.getCategoryCode());
        tagTreeNode.setCategoryName(tagCategorySaveReqVO.getCategoryName());
        tagTreeNode.setSortOrder(tagCategorySaveReqVO.getSortOrder() == null ? 0 : tagCategorySaveReqVO.getSortOrder());
        tagTreeNode.setDescription(tagCategorySaveReqVO.getDescription());
        tagTreeNode.setStatus(TagEnableStatusEnum.ENABLED.getCode());
        initializeTagCategoryAuditFields(tagTreeNode);
        if (parentTagTreeNode == null) {
            tagTree.getTree().add(tagTreeNode);
        } else {
            parentTagTreeNode.getChildren().add(tagTreeNode);
        }
        tagDraftManager.saveDraft(tagDraftContext.tagTreeVersion(), tagTree);
    }

    /**
     * 修改目录时允许移动父节点，但禁止移动到自身或自身后代，避免形成目录环。
     */
    private void updateTagCategory(TagCategorySaveReqVO tagCategorySaveReqVO,
                                   TagDraftManager.DraftContext tagDraftContext,
                                   TagCategoryDTO tagTreeNode) {
        TagTreeDTO tagTree = tagDraftContext.tagTree();
        validateTagCategoryCanChange(tagTreeNode);
        String newParentTagCategoryCode = normalizeParentTagCategoryCode(
                tagCategorySaveReqVO.getParentCategoryCode());
        TagCategoryDTO newParentTagTreeNode = getParentTagTreeNode(tagTree, newParentTagCategoryCode);
        if (newParentTagTreeNode != null && !newParentTagTreeNode.getTags().isEmpty()) {
            throw exception(TAG_CATEGORY_HAS_TAG);
        }
        if (newParentTagTreeNode != null
                && (newParentTagTreeNode.getCategoryCode().equals(tagTreeNode.getCategoryCode())
                || containsTagTreeNode(tagTreeNode, newParentTagTreeNode.getCategoryCode()))) {
            throw exception(TAG_CATEGORY_PARENT_INVALID);
        }
        // 父节点变化时先从原位置摘除，再挂载到新位置；保存草稿时统一重算层级和路径。
        if (!tagTreeNode.getParentCategoryCode().equals(newParentTagCategoryCode)) {
            removeTagTreeNode(tagTree.getTree(), tagTreeNode.getCategoryCode());
            if (newParentTagTreeNode == null) {
                tagTree.getTree().add(tagTreeNode);
            } else {
                newParentTagTreeNode.getChildren().add(tagTreeNode);
            }
            tagTreeNode.setParentCategoryCode(newParentTagCategoryCode);
        }
        tagTreeNode.setCategoryName(tagCategorySaveReqVO.getCategoryName());
        tagTreeNode.setSortOrder(tagCategorySaveReqVO.getSortOrder() == null ? 0 : tagCategorySaveReqVO.getSortOrder());
        tagTreeNode.setDescription(tagCategorySaveReqVO.getDescription());
        markTagCategoryUpdated(tagTreeNode);
        tagDraftManager.saveDraft(tagDraftContext.tagTreeVersion(), tagTree);
    }

    /**
     * 目录状态属于版本内容，状态变更同样受待审核写锁约束。
     */
    @Override
    @LogRecord(type = TAG_CATEGORY_TYPE, subType = TAG_CATEGORY_CHANGE_STATUS_SUB_TYPE, bizNo = "{{#tagCategoryCode}}", success = TAG_CATEGORY_CHANGE_STATUS_SUCCESS)
    @Transactional(rollbackFor = Exception.class)
    public void changeStatus(String tagCategoryCode, Integer tagCategoryStatus) {
        if (!TagEnableStatusEnum.isValid(tagCategoryStatus)) {
            throw exception(TAG_STATUS_INVALID);
        }
        TagDraftManager.DraftContext tagDraftContext = tagDraftManager.getOrCreateEditableDraft();
        TagCategoryDTO tagTreeNode = requireTagTreeNode(tagDraftContext.tagTree(), tagCategoryCode);
        validateTagCategoryCanChange(tagTreeNode);
        tagTreeNode.setStatus(tagCategoryStatus);
        markTagCategoryUpdated(tagTreeNode);
        tagDraftManager.saveDraft(tagDraftContext.tagTreeVersion(), tagDraftContext.tagTree());
    }

    /**
     * 只允许删除空目录，防止下级目录或标签随目录被隐式级联删除。
     */
    @Override
    @LogRecord(type = TAG_CATEGORY_TYPE, subType = TAG_CATEGORY_DELETE_SUB_TYPE, bizNo = "{{#tagCategoryCode}}", success = TAG_CATEGORY_DELETE_SUCCESS)
    @Transactional(rollbackFor = Exception.class)
    public void deleteCategory(String tagCategoryCode) {
        TagDraftManager.DraftContext tagDraftContext = tagDraftManager.getOrCreateEditableDraft();
        TagCategoryDTO tagTreeNode = requireTagTreeNode(tagDraftContext.tagTree(), tagCategoryCode);
        validateTagCategoryCanChange(tagTreeNode);
        if (!tagTreeNode.getChildren().isEmpty() || !tagTreeNode.getTags().isEmpty()) {
            throw exception(TAG_CATEGORY_NOT_EMPTY);
        }
        removeTagTreeNode(tagDraftContext.tagTree().getTree(), tagCategoryCode);
        tagDraftManager.saveDraft(tagDraftContext.tagTreeVersion(), tagDraftContext.tagTree());
    }

    private void validateTagCategoryCodeUnique(TagTreeDTO tagTree, String tagCategoryCode) {
        TagCategoryDTO existingTagTreeNode = TagTreeAssembler.findNodeByCode(tagTree, tagCategoryCode);
        if (existingTagTreeNode != null) {
            throw exception(TAG_CATEGORY_CODE_DUPLICATE);
        }
    }

    private TagCategoryDTO getParentTagTreeNode(TagTreeDTO tagTree, String parentTagCategoryCode) {
        String normalizedParentTagCategoryCode = normalizeParentTagCategoryCode(parentTagCategoryCode);
        if (normalizedParentTagCategoryCode.isEmpty()) {
            return null;
        }
        TagCategoryDTO parentTagTreeNode = TagTreeAssembler.findNodeByCode(
                tagTree, normalizedParentTagCategoryCode);
        if (parentTagTreeNode == null) {
            throw exception(TAG_CATEGORY_PARENT_NOT_EXISTS);
        }
        return parentTagTreeNode;
    }

    private TagCategoryDTO requireTagTreeNode(TagTreeDTO tagTree, String tagCategoryCode) {
        TagCategoryDTO tagTreeNode = TagTreeAssembler.findNodeByCode(tagTree, tagCategoryCode);
        if (tagTreeNode == null) {
            throw exception(TAG_CATEGORY_NOT_EXISTS);
        }
        return tagTreeNode;
    }

    /**
     * 同时检查当前变更树和上线树中的同编码目录，防止旧草稿遗漏已打标标签后绕过保护。
     */
    private void validateTagCategoryCanChange(TagCategoryDTO tagTreeNode) {
        TagCategoryDTO activeTagTreeNode = TagTreeAssembler.findNodeByCode(
                tagDraftManager.getActiveTree(), tagTreeNode.getCategoryCode());
        tagUsageGuard.validateTagCategoryCanChange(tagTreeNode, activeTagTreeNode);
    }

    /**
     * 判断候选父目录是否位于当前目录子树中，用于阻断循环父子关系。
     */
    private boolean containsTagTreeNode(TagCategoryDTO tagTreeNode, String tagCategoryCode) {
        return tagTreeNode.getChildren().stream().anyMatch(childTagTreeNode ->
                childTagTreeNode.getCategoryCode().equals(tagCategoryCode)
                        || containsTagTreeNode(childTagTreeNode, tagCategoryCode));
    }

    /**
     * 从树中摘除目录节点；调用前已经校验目录为空，因此不执行隐式级联删除。
     */
    private boolean removeTagTreeNode(List<TagCategoryDTO> tagTreeNodeList, String tagCategoryCode) {
        if (tagTreeNodeList.removeIf(tagTreeNode -> tagTreeNode.getCategoryCode().equals(tagCategoryCode))) {
            return true;
        }
        return tagTreeNodeList.stream().anyMatch(tagTreeNode ->
                removeTagTreeNode(tagTreeNode.getChildren(), tagCategoryCode));
    }

    private String normalizeParentTagCategoryCode(String parentTagCategoryCode) {
        return parentTagCategoryCode == null ? "" : parentTagCategoryCode.trim();
    }

    /** 新增目录时记录当前登录用户名称，不把用户 ID 写入快照。 */
    private void initializeTagCategoryAuditFields(TagCategoryDTO tagTreeNode) {
        LocalDateTime currentTime = LocalDateTime.now();
        String currentOperatorName = getCurrentOperatorName();
        tagTreeNode.setCreator(currentOperatorName);
        tagTreeNode.setCreateTime(currentTime);
        tagTreeNode.setUpdater(currentOperatorName);
        tagTreeNode.setUpdateTime(currentTime);
    }

    /** 目录业务字段或状态变化时刷新最后更新人名称和更新时间。 */
    private void markTagCategoryUpdated(TagCategoryDTO tagTreeNode) {
        tagTreeNode.setUpdater(getCurrentOperatorName());
        tagTreeNode.setUpdateTime(LocalDateTime.now());
    }

    private String getCurrentOperatorName() {
        String currentOperatorName = getLoginUserNickname();
        return currentOperatorName == null ? "" : currentOperatorName;
    }
}

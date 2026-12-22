package com.deepway.adc.datamini.service.impl;

import com.deepway.adc.datamini.service.TagDefinitionService;
import com.deepway.adc.framework.common.util.json.JsonUtils;
import com.deepway.adc.datamini.controller.vo.tag.TagDefinitionSaveReqVO;
import com.deepway.adc.datamini.service.dto.tag.TagCategoryDTO;
import com.deepway.adc.datamini.service.dto.tag.TagTreeDTO;
import com.deepway.adc.datamini.service.dto.tag.TagDefinitionDTO;
import com.deepway.adc.datamini.convert.tag.TagTreeAssembler;
import com.deepway.adc.datamini.enums.tag.TagEnableStatusEnum;
import com.deepway.adc.datamini.enums.tag.TagSaveModeEnum;
import com.deepway.adc.datamini.enums.tag.TagValueTypeEnum;
import com.deepway.adc.datamini.service.support.TagDraftManager;
import com.deepway.adc.datamini.service.support.TagUsageGuard;
import com.mzt.logapi.starter.annotation.LogRecord;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.validation.annotation.Validated;

import java.time.LocalDateTime;
import java.util.Collection;
import java.util.Objects;

import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;
import static com.deepway.adc.framework.security.core.util.SecurityFrameworkUtils.getLoginUserNickname;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_CATEGORY_HAS_CHILD;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_CATEGORY_NOT_EXISTS;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_DEFINITION_CODE_DUPLICATE;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_DEFINITION_NOT_EXISTS;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_SAVE_MODE_INVALID;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_STATUS_INVALID;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_VALUE_CONFIG_INVALID;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_VALUE_TYPE_INVALID;
import static com.deepway.adc.datamini.enums.LogRecordConstants.TAG_DEFINITION_DELETE_SUB_TYPE;
import static com.deepway.adc.datamini.enums.LogRecordConstants.TAG_DEFINITION_DELETE_SUCCESS;
import static com.deepway.adc.datamini.enums.LogRecordConstants.TAG_DEFINITION_SAVE_SUB_TYPE;
import static com.deepway.adc.datamini.enums.LogRecordConstants.TAG_DEFINITION_SAVE_SUCCESS;
import static com.deepway.adc.datamini.enums.LogRecordConstants.TAG_DEFINITION_TYPE;

/**
 * 标签定义 Service 实现。
 *
 * <p>标签编辑只写版本快照，不直接改动 {@code infra_tag_definition} 当前发布表。</p>
 */
@Service
@Validated
public class TagDefinitionServiceImpl implements TagDefinitionService {

    @Resource
    private TagDraftManager tagDraftManager;
    @Resource
    private TagUsageGuard tagUsageGuard;

    /**
     * 按显式保存模式新增或修改标签，防止重复新增请求误改已有标签。
     */
    @Override
    @LogRecord(type = TAG_DEFINITION_TYPE, subType = TAG_DEFINITION_SAVE_SUB_TYPE, bizNo = "{{#_ret}}", success = TAG_DEFINITION_SAVE_SUCCESS)
    @Transactional(rollbackFor = Exception.class)
    public String saveDefinition(TagDefinitionSaveReqVO tagDefinitionSaveReqVO) {
        TagSaveModeEnum tagSaveMode = TagSaveModeEnum.valueOfCode(tagDefinitionSaveReqVO.getSaveMode());
        if (tagSaveMode == null) {
            throw exception(TAG_SAVE_MODE_INVALID);
        }
        TagDraftManager.DraftContext tagDraftContext = tagDraftManager.getOrCreateEditableDraft();
        TagDefinitionDTO existingTagTreeTag = TagTreeAssembler.findTagByCode(
                tagDraftContext.tagTree(), tagDefinitionSaveReqVO.getTagCode());
        if (TagSaveModeEnum.CREATE.equals(tagSaveMode)) {
            if (existingTagTreeTag != null) {
                throw exception(TAG_DEFINITION_CODE_DUPLICATE);
            }
            createTagDefinition(tagDefinitionSaveReqVO, tagDraftContext);
            return tagDefinitionSaveReqVO.getTagCode();
        }
        if (existingTagTreeTag == null) {
            throw exception(TAG_DEFINITION_NOT_EXISTS);
        }
        updateTagDefinition(tagDefinitionSaveReqVO, tagDraftContext, existingTagTreeTag);
        return tagDefinitionSaveReqVO.getTagCode();
    }

    /**
     * 新标签只能挂在没有下级目录的叶子目录，并在整个版本内保持编码唯一。
     */
    private void createTagDefinition(TagDefinitionSaveReqVO tagDefinitionSaveReqVO,
                                     TagDraftManager.DraftContext tagDraftContext) {
        Integer tagDefinitionStatus = tagDefinitionSaveReqVO.getStatus() == null
                ? TagEnableStatusEnum.ENABLED.getCode() : tagDefinitionSaveReqVO.getStatus();
        validateTagValueDefinition(tagDefinitionSaveReqVO, tagDefinitionStatus);
        TagTreeDTO tagTree = tagDraftContext.tagTree();
        // 旧草稿可能早于当前上线版本创建，新增时还需校验当前上线树，避免复用已发布标签编码。
        validateTagDefinitionCodeUnique(tagDraftManager.getActiveTree(), tagDefinitionSaveReqVO.getTagCode());
        // 历史打标结果仍通过 tagCode 解释，已使用编码不能被重新创建为另一套定义。
        tagUsageGuard.validateTagDefinitionCanChange(tagDefinitionSaveReqVO.getTagCode());
        TagCategoryDTO tagCategoryNode = requireTagCategoryNode(tagTree, tagDefinitionSaveReqVO.getCategoryCode());
        // 含下级目录的节点不是叶子节点，不能再直接挂载标签。
        if (!tagCategoryNode.getChildren().isEmpty()) {
            throw exception(TAG_CATEGORY_HAS_CHILD);
        }
        TagDefinitionDTO tagTreeTag = new TagDefinitionDTO();
        applyTagDefinition(tagTreeTag, tagDefinitionSaveReqVO, tagDefinitionStatus);
        initializeTagDefinitionAuditFields(tagTreeTag);
        tagCategoryNode.getTags().add(tagTreeTag);
        tagDraftManager.saveDraft(tagDraftContext.tagTreeVersion(), tagTree);
    }

    /**
     * 标签跨目录移动时同时维护原目录和目标目录集合，目标目录仍必须是叶子目录。
     */
    private void updateTagDefinition(TagDefinitionSaveReqVO requestTagDefinitionSaveReqVO,
                                     TagDraftManager.DraftContext tagDraftContext,
                                     TagDefinitionDTO tagTreeTag) {
        // 前端不动：请求里为 null 的字段一律沿用快照原值，只有显式传空串才是清空。
        TagDefinitionSaveReqVO tagDefinitionSaveReqVO = mergeWithSnapshot(requestTagDefinitionSaveReqVO, tagTreeTag);
        Integer tagDefinitionStatus = tagDefinitionSaveReqVO.getStatus();
        validateTagValueDefinition(tagDefinitionSaveReqVO, tagDefinitionStatus);
        TagTreeDTO tagTree = tagDraftContext.tagTree();
        // 改名、改描述、改单位不再触发保护；改值类型、换目录、下线走标签级，删选项、改选项名走值级。
        TagDefinitionDTO candidateTagTreeTag = TagTreeAssembler.copyTag(tagTreeTag);
        applyTagDefinition(candidateTagTreeTag, tagDefinitionSaveReqVO, tagDefinitionStatus);
        tagUsageGuard.validateTagDefinitionCanChange(tagTreeTag, candidateTagTreeTag);
        TagCategoryDTO targetTagCategoryNode = requireTagCategoryNode(
                tagTree, tagDefinitionSaveReqVO.getCategoryCode());
        if (!targetTagCategoryNode.getChildren().isEmpty()) {
            throw exception(TAG_CATEGORY_HAS_CHILD);
        }
        if (!tagTreeTag.getCategoryCode().equals(tagDefinitionSaveReqVO.getCategoryCode())) {
            // 标签移动时同时维护原目录和目标目录中的标签集合。
            TagCategoryDTO originalTagCategoryNode = requireTagCategoryNode(
                    tagTree, tagTreeTag.getCategoryCode());
            originalTagCategoryNode.getTags().removeIf(originalTagTreeTag ->
                    originalTagTreeTag.getTagCode().equals(tagTreeTag.getTagCode()));
            targetTagCategoryNode.getTags().add(tagTreeTag);
        }
        applyTagDefinition(tagTreeTag, tagDefinitionSaveReqVO, tagDefinitionStatus);
        markTagDefinitionUpdated(tagTreeTag);
        tagDraftManager.saveDraft(tagDraftContext.tagTreeVersion(), tagTree);
    }

    /**
     * 删除仅修改当前草稿快照，审核通过前不会影响线上打标。
     */
    @Override
    @LogRecord(type = TAG_DEFINITION_TYPE, subType = TAG_DEFINITION_DELETE_SUB_TYPE, bizNo = "{{#tagDefinitionCode}}", success = TAG_DEFINITION_DELETE_SUCCESS)
    @Transactional(rollbackFor = Exception.class)
    public void deleteDefinition(String tagDefinitionCode) {
        TagDraftManager.DraftContext tagDraftContext = tagDraftManager.getOrCreateEditableDraft();
        TagDefinitionDTO tagTreeTag = requireTagTreeTag(tagDraftContext.tagTree(), tagDefinitionCode);
        tagUsageGuard.validateTagDefinitionCanChange(tagTreeTag.getTagCode());
        TagCategoryDTO tagCategoryNode = requireTagCategoryNode(
                tagDraftContext.tagTree(), tagTreeTag.getCategoryCode());
        tagCategoryNode.getTags().removeIf(candidateTagTreeTag ->
                candidateTagTreeTag.getTagCode().equals(tagDefinitionCode));
        tagDraftManager.saveDraft(tagDraftContext.tagTreeVersion(), tagDraftContext.tagTree());
    }

    /**
     * 按值类型校验配置结构；枚举类型必须至少提供一个可选值。
     */
    private void validateTagValueDefinition(TagDefinitionSaveReqVO tagDefinitionSaveReqVO,
                                            Integer tagDefinitionStatus) {
        if (!TagValueTypeEnum.isValid(tagDefinitionSaveReqVO.getValueType())) {
            throw exception(TAG_VALUE_TYPE_INVALID);
        }
        if (!TagEnableStatusEnum.isValid(tagDefinitionStatus)) {
            throw exception(TAG_STATUS_INVALID);
        }
        if (tagDefinitionSaveReqVO.getValueConfig() != null
                && !tagDefinitionSaveReqVO.getValueConfig().isBlank()
                && !JsonUtils.isJson(tagDefinitionSaveReqVO.getValueConfig())) {
            throw exception(TAG_VALUE_CONFIG_INVALID);
        }
        if (TagValueTypeEnum.ENUM.getCode().equals(tagDefinitionSaveReqVO.getValueType())) {
            // 枚举配置只保存可直接展示和落库的名称，避免打标结果再维护枚举 code 映射。
            Object tagValueConfig = parseTagValueConfig(tagDefinitionSaveReqVO.getValueConfig());
            if (!(tagValueConfig instanceof Collection<?> enumValueCollection)
                    || enumValueCollection.isEmpty()
                    || enumValueCollection.stream().anyMatch(enumValue ->
                    !(enumValue instanceof String enumValueName) || enumValueName.isBlank())) {
                throw exception(TAG_VALUE_CONFIG_INVALID);
            }
        }
    }

    /**
     * 把请求里没提供的字段用快照原值补齐。「没提供」的判据是 null——JSON 反序列化天然区分
     * 未传字段和显式传的空串，空串按清空处理。合并之后下游的校验、差集、落草稿全部照旧，不需要再各自判空。
     */
    private TagDefinitionSaveReqVO mergeWithSnapshot(TagDefinitionSaveReqVO requestTagDefinitionSaveReqVO,
                                                     TagDefinitionDTO tagTreeTag) {
        TagDefinitionSaveReqVO mergedTagDefinitionSaveReqVO = new TagDefinitionSaveReqVO();
        mergedTagDefinitionSaveReqVO.setSaveMode(requestTagDefinitionSaveReqVO.getSaveMode());
        mergedTagDefinitionSaveReqVO.setTagCode(requestTagDefinitionSaveReqVO.getTagCode());
        mergedTagDefinitionSaveReqVO.setTagName(requestTagDefinitionSaveReqVO.getTagName());
        mergedTagDefinitionSaveReqVO.setCategoryCode(requestTagDefinitionSaveReqVO.getCategoryCode());
        mergedTagDefinitionSaveReqVO.setValueType(requestTagDefinitionSaveReqVO.getValueType());
        mergedTagDefinitionSaveReqVO.setValueConfig(requestTagDefinitionSaveReqVO.getValueConfig() == null ? snapshotValueConfig(tagTreeTag) : requestTagDefinitionSaveReqVO.getValueConfig());
        mergedTagDefinitionSaveReqVO.setValueUnit(requestTagDefinitionSaveReqVO.getValueUnit() == null ? tagTreeTag.getValueUnit() : requestTagDefinitionSaveReqVO.getValueUnit());
        mergedTagDefinitionSaveReqVO.setDescription(requestTagDefinitionSaveReqVO.getDescription() == null ? tagTreeTag.getDescription() : requestTagDefinitionSaveReqVO.getDescription());
        mergedTagDefinitionSaveReqVO.setStatus(requestTagDefinitionSaveReqVO.getStatus() == null ? tagTreeTag.getStatus() : requestTagDefinitionSaveReqVO.getStatus());
        return mergedTagDefinitionSaveReqVO;
    }

    /** 快照里的值配置是已解析的对象，合并回请求时要转回 JSON 字符串，与请求字段保持同一形态。 */
    private String snapshotValueConfig(TagDefinitionDTO tagTreeTag) {
        return tagTreeTag.getValueConfig() == null ? null : JsonUtils.toJsonString(tagTreeTag.getValueConfig());
    }

    private void applyTagDefinition(TagDefinitionDTO tagTreeTag,
                                    TagDefinitionSaveReqVO tagDefinitionSaveReqVO,
                                    Integer tagDefinitionStatus) {
        tagTreeTag.setTagCode(tagDefinitionSaveReqVO.getTagCode());
        tagTreeTag.setTagName(tagDefinitionSaveReqVO.getTagName());
        tagTreeTag.setCategoryCode(tagDefinitionSaveReqVO.getCategoryCode());
        tagTreeTag.setValueType(tagDefinitionSaveReqVO.getValueType());
        tagTreeTag.setValueConfig(parseTagValueConfig(tagDefinitionSaveReqVO.getValueConfig()));
        tagTreeTag.setValueUnit(tagDefinitionSaveReqVO.getValueUnit());
        tagTreeTag.setDescription(tagDefinitionSaveReqVO.getDescription());
        tagTreeTag.setStatus(tagDefinitionStatus);
    }

    private Object parseTagValueConfig(String tagValueConfig) {
        return tagValueConfig == null || tagValueConfig.isBlank()
                ? null : JsonUtils.parseObject(tagValueConfig, Object.class);
    }

    private TagCategoryDTO requireTagCategoryNode(TagTreeDTO tagTree, String tagCategoryCode) {
        TagCategoryDTO tagCategoryNode = TagTreeAssembler.findNodeByCode(tagTree, tagCategoryCode);
        if (tagCategoryNode == null) {
            throw exception(TAG_CATEGORY_NOT_EXISTS);
        }
        return tagCategoryNode;
    }

    private TagDefinitionDTO requireTagTreeTag(TagTreeDTO tagTree, String tagDefinitionCode) {
        TagDefinitionDTO tagTreeTag = TagTreeAssembler.findTagByCode(tagTree, tagDefinitionCode);
        if (tagTreeTag == null) {
            throw exception(TAG_DEFINITION_NOT_EXISTS);
        }
        return tagTreeTag;
    }

    /**
     * 校验指定标签树内的标签编码唯一性，不查询历史版本。
     */
    private void validateTagDefinitionCodeUnique(TagTreeDTO tagTree, String tagDefinitionCode) {
        boolean tagDefinitionCodeExists = TagTreeAssembler.flattenTags(tagTree).stream()
                .anyMatch(tagTreeTag -> Objects.equals(tagTreeTag.getTagCode(), tagDefinitionCode));
        if (tagDefinitionCodeExists) {
            throw exception(TAG_DEFINITION_CODE_DUPLICATE);
        }
    }

    /** 新增标签时记录当前登录用户名称，不把用户 ID 写入快照。 */
    private void initializeTagDefinitionAuditFields(TagDefinitionDTO tagTreeTag) {
        LocalDateTime currentTime = LocalDateTime.now();
        String currentOperatorName = getCurrentOperatorName();
        tagTreeTag.setCreator(currentOperatorName);
        tagTreeTag.setCreateTime(currentTime);
        tagTreeTag.setUpdater(currentOperatorName);
        tagTreeTag.setUpdateTime(currentTime);
    }

    /** 标签定义变化时刷新最后更新人名称和更新时间。 */
    private void markTagDefinitionUpdated(TagDefinitionDTO tagTreeTag) {
        tagTreeTag.setUpdater(getCurrentOperatorName());
        tagTreeTag.setUpdateTime(LocalDateTime.now());
    }

    private String getCurrentOperatorName() {
        String currentOperatorName = getLoginUserNickname();
        return currentOperatorName == null ? "" : currentOperatorName;
    }

}

package com.deepway.adc.datamini.service.impl;

import com.deepway.adc.datamini.service.TagVersionService;
import com.deepway.adc.framework.common.util.json.JsonUtils;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.datamini.service.dto.tag.TagCategoryDTO;
import com.deepway.adc.datamini.service.dto.tag.TagTreeDTO;
import com.deepway.adc.datamini.service.dto.tag.TagDefinitionDTO;
import com.deepway.adc.datamini.controller.vo.tag.TagVersionDetailRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagVersionPageReqVO;
import com.deepway.adc.datamini.controller.vo.tag.TagVersionPublishedDiffRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagVersionRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagVersionReviewReqVO;
import com.deepway.adc.datamini.controller.vo.tag.TagVersionRollbackReqVO;
import com.deepway.adc.datamini.convert.tag.TagTreeAssembler;
import com.deepway.adc.datamini.convert.tag.TagTreeConvert;
import com.deepway.adc.datamini.dal.dataobject.tag.TagCategoryDO;
import com.deepway.adc.datamini.dal.dataobject.tag.TagDefinitionDO;
import com.deepway.adc.datamini.dal.dataobject.tag.TagTreeVersionDO;
import com.deepway.adc.datamini.repository.tag.TagCategoryRepository;
import com.deepway.adc.datamini.repository.tag.TagDefinitionRepository;
import com.deepway.adc.datamini.repository.tag.TagTreeVersionRepository;
import com.deepway.adc.datamini.repository.query.tag.TagVersionPageQuery;
import com.deepway.adc.datamini.enums.tag.TagTreeVersionActiveStatusEnum;
import com.deepway.adc.datamini.enums.tag.TagTreeVersionStatusEnum;
import com.deepway.adc.datamini.service.support.TagDraftManager;
import com.deepway.adc.datamini.service.dto.tag.TagTreePublishedDiffDTO;
import com.deepway.adc.datamini.service.support.TagTreeVersionCodeGenerator;
import com.deepway.adc.datamini.service.support.TagUsageGuard;
import com.mzt.logapi.starter.annotation.LogRecord;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.validation.annotation.Validated;

import java.time.LocalDateTime;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;

import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;
import static com.deepway.adc.framework.security.core.util.SecurityFrameworkUtils.getLoginUserNickname;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_CATEGORY_HAS_TAG;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_VERSION_DIFF_INVALID;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_VERSION_NOT_EXISTS;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_VERSION_REJECT_REASON_REQUIRED;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_VERSION_STATUS_INVALID;
import static com.deepway.adc.datamini.enums.LogRecordConstants.TAG_VERSION_ABANDON_SUB_TYPE;
import static com.deepway.adc.datamini.enums.LogRecordConstants.TAG_VERSION_ABANDON_SUCCESS;
import static com.deepway.adc.datamini.enums.LogRecordConstants.TAG_VERSION_REVIEW_SUB_TYPE;
import static com.deepway.adc.datamini.enums.LogRecordConstants.TAG_VERSION_REVIEW_SUCCESS;
import static com.deepway.adc.datamini.enums.LogRecordConstants.TAG_VERSION_ROLLBACK_SUB_TYPE;
import static com.deepway.adc.datamini.enums.LogRecordConstants.TAG_VERSION_ROLLBACK_SUCCESS;
import static com.deepway.adc.datamini.enums.LogRecordConstants.TAG_VERSION_SUBMIT_REVIEW_SUB_TYPE;
import static com.deepway.adc.datamini.enums.LogRecordConstants.TAG_VERSION_SUBMIT_REVIEW_SUCCESS;
import static com.deepway.adc.datamini.enums.LogRecordConstants.TAG_VERSION_TYPE;

/**
 * 标签树版本 Service 实现。
 *
 * <p>{@code infra_tag_tree_version} 保存草稿、审核和历史快照；{@code infra_tag_category} 与
 * {@code infra_tag_definition} 只是当前发布版本的查询投影。</p>
 */
@Service
@Validated
public class TagVersionServiceImpl implements TagVersionService {

    @Resource
    private TagTreeVersionRepository tagTreeVersionRepository;
    @Resource
    private TagCategoryRepository tagCategoryRepository;
    @Resource
    private TagDefinitionRepository tagDefinitionRepository;
    @Resource
    private TagDraftManager tagDraftManager;
    @Resource
    private TagUsageGuard tagUsageGuard;

    /**
     * 草稿版本提交审核。
     *
     * <p>提交前校验完整树并压缩 workingPatch，进入待审核后快照不可再修改。</p>
     */
    @Override
    @LogRecord(type = TAG_VERSION_TYPE, subType = TAG_VERSION_SUBMIT_REVIEW_SUB_TYPE, bizNo = "{{#tagTreeVersionCode}}", success = TAG_VERSION_SUBMIT_REVIEW_SUCCESS)
    @Transactional(rollbackFor = Exception.class)
    public void submitReview(String tagTreeVersionCode) {
        // 所有状态变更共用同一把数据库行锁，避免并发提交或发布相互覆盖。
        tagTreeVersionRepository.lockVersionState();
        tagDraftManager.ensureNoPendingReview();
        TagTreeVersionDO tagTreeVersion = requireTagTreeVersion(tagTreeVersionCode);
        if (!TagTreeVersionStatusEnum.DRAFT.getCode().equals(tagTreeVersion.getStatus())) {
            throw exception(TAG_VERSION_STATUS_INVALID);
        }
        TagTreeDTO tagTreeSnapshot = tagDraftManager.parseSnapshot(tagTreeVersion);
        // 提交前再次校验完整树，防止无效快照进入审核流程。
        validateTagTree(tagTreeSnapshot);
        tagUsageGuard.validatePublishedTagTreeChanges(tagDraftManager.getActiveTree(), tagTreeSnapshot);
        tagDraftManager.compactDraft(tagTreeVersion, tagTreeSnapshot);
        tagTreeVersion.setStatus(TagTreeVersionStatusEnum.PENDING_REVIEW.getCode());
        tagTreeVersion.setRejectReason(null);
        tagTreeVersion.setReviewer(null);
        tagTreeVersion.setReviewTime(null);
        markTagTreeVersionUpdated(tagTreeVersion);
        tagTreeVersionRepository.update(tagTreeVersion);
    }

    /**
     * 审核草稿发布申请，不接受当前上线版本或其他历史状态。
     */
    @Override
    @LogRecord(type = TAG_VERSION_TYPE, subType = TAG_VERSION_REVIEW_SUB_TYPE, bizNo = "{{#tagVersionReviewReqVO.versionCode}}", success = TAG_VERSION_REVIEW_SUCCESS)
    @Transactional(rollbackFor = Exception.class)
    public synchronized void reviewVersion(TagVersionReviewReqVO tagVersionReviewReqVO) {
        tagTreeVersionRepository.lockVersionState();
        TagTreeVersionDO tagTreeVersion = requireTagTreeVersion(tagVersionReviewReqVO.getVersionCode());
        if (!TagTreeVersionStatusEnum.PENDING_REVIEW.getCode().equals(tagTreeVersion.getStatus())
                || !TagTreeVersionActiveStatusEnum.INACTIVE.getCode().equals(tagTreeVersion.getIsActive())) {
            throw exception(TAG_VERSION_STATUS_INVALID);
        }
        if (!tagVersionReviewReqVO.getApproved() && (tagVersionReviewReqVO.getRejectReason() == null
                || tagVersionReviewReqVO.getRejectReason().isBlank())) {
            throw exception(TAG_VERSION_REJECT_REASON_REQUIRED);
        }
        tagTreeVersion.setReviewer(getCurrentOperatorName());
        tagTreeVersion.setReviewTime(LocalDateTime.now());
        reviewPublishRequest(tagTreeVersion, tagVersionReviewReqVO);
        markTagTreeVersionUpdated(tagTreeVersion);
        tagTreeVersionRepository.update(tagTreeVersion);
    }

    /**
     * 草稿可以主动废弃；全局存在待审核版本时禁止废弃草稿。
     */
    @Override
    @LogRecord(type = TAG_VERSION_TYPE, subType = TAG_VERSION_ABANDON_SUB_TYPE, bizNo = "{{#tagTreeVersionCode}}", success = TAG_VERSION_ABANDON_SUCCESS)
    @Transactional(rollbackFor = Exception.class)
    public void abandonVersion(String tagTreeVersionCode) {
        tagTreeVersionRepository.lockVersionState();
        tagDraftManager.ensureNoPendingReview();
        TagTreeVersionDO tagTreeVersion = requireTagTreeVersion(tagTreeVersionCode);
        if (!TagTreeVersionStatusEnum.DRAFT.getCode().equals(tagTreeVersion.getStatus())) {
            throw exception(TAG_VERSION_STATUS_INVALID);
        }
        tagTreeVersion.setStatus(TagTreeVersionStatusEnum.DEPRECATED.getCode());
        tagTreeVersion.setIsActive(TagTreeVersionActiveStatusEnum.INACTIVE.getCode());
        markTagTreeVersionUpdated(tagTreeVersion);
        tagTreeVersionRepository.update(tagTreeVersion);
    }

    /**
     * 以历史快照创建新的草稿版本，不直接改变当前上线版本。
     */
    @Override
    @LogRecord(type = TAG_VERSION_TYPE, subType = TAG_VERSION_ROLLBACK_SUB_TYPE, bizNo = "{{#_ret.versionCode}}", success = TAG_VERSION_ROLLBACK_SUCCESS)
    @Transactional(rollbackFor = Exception.class)
    public TagVersionRespVO rollback(TagVersionRollbackReqVO tagVersionRollbackReqVO) {
        tagTreeVersionRepository.lockVersionState();
        tagDraftManager.ensureNoPendingReview();
        TagTreeVersionDO editableTagTreeVersion = tagTreeVersionRepository.selectLatestByStatuses(
                List.of(TagTreeVersionStatusEnum.DRAFT.getCode()));
        if (editableTagTreeVersion != null) {
            throw exception(TAG_VERSION_STATUS_INVALID);
        }
        TagTreeVersionDO targetTagTreeVersion = requireTagTreeVersion(
                tagVersionRollbackReqVO.getTargetVersionCode());
        if (!TagTreeVersionStatusEnum.isRollbackSource(targetTagTreeVersion.getStatus())) {
            throw exception(TAG_VERSION_STATUS_INVALID);
        }
        String rollbackTagTreeVersionCode = TagTreeVersionCodeGenerator.nextVersionCode(
                tagTreeVersionRepository.selectVersionCodes());
        TagTreeDTO rollbackTagTree = TagTreeAssembler.deepCopy(
                tagDraftManager.parseSnapshot(targetTagTreeVersion));
        rollbackTagTree.setVersionCode(rollbackTagTreeVersionCode);
        TagTreeVersionDO rollbackTagTreeVersion = new TagTreeVersionDO();
        rollbackTagTreeVersion.setVersionCode(rollbackTagTreeVersionCode);
        rollbackTagTreeVersion.setVersionName("标签树-" + rollbackTagTreeVersionCode);
        rollbackTagTreeVersion.setDescription("恢复版本 " + targetTagTreeVersion.getVersionCode());
        rollbackTagTreeVersion.setStatus(TagTreeVersionStatusEnum.DRAFT.getCode());
        rollbackTagTreeVersion.setIsActive(TagTreeVersionActiveStatusEnum.INACTIVE.getCode());
        rollbackTagTreeVersion.setSnapshotData(TagTreeAssembler.toJson(rollbackTagTree));
        initializeTagTreeVersionAuditFields(rollbackTagTreeVersion);
        tagTreeVersionRepository.insert(rollbackTagTreeVersion);
        tagDraftManager.saveDraft(rollbackTagTreeVersion, rollbackTagTree);
        return convertToTagVersionRespVO(rollbackTagTreeVersion);
    }

    /**
     * 版本详情一次返回审核所需的元数据、快照统计和冻结发布差异。
     */
    @Override
    public TagVersionDetailRespVO getVersionDetail(String tagTreeVersionCode) {
        TagTreeVersionDO tagTreeVersion = requireTagTreeVersion(tagTreeVersionCode);
        TagVersionDetailRespVO tagVersionDetailRespVO = new TagVersionDetailRespVO();
        fillTagVersionRespVO(tagVersionDetailRespVO, tagTreeVersion);
        TagTreeDTO tagTreeSnapshot = tagDraftManager.parseSnapshot(tagTreeVersion);
        tagVersionDetailRespVO.setTotalCategories(tagTreeSnapshot.getTotalCategories());
        tagVersionDetailRespVO.setTotalTags(tagTreeSnapshot.getTotalTags());
        tagVersionDetailRespVO.setPublishedDiff(convertToTagVersionPublishedDiffRespVO(
                tagDraftManager.getExecutablePublishedDiff(tagTreeVersion)));
        return tagVersionDetailRespVO;
    }

    /**
     * 版本列表在数据库完成筛选和分页，避免前端为两个搜索框加载全部历史版本。
     */
    @Override
    public PageResult<TagVersionRespVO> getVersionPage(TagVersionPageReqVO tagVersionPageReqVO) {
        TagVersionPageQuery tagVersionPageQuery = new TagVersionPageQuery();
        tagVersionPageQuery.setPageNo(tagVersionPageReqVO.getPageNo());
        tagVersionPageQuery.setPageSize(tagVersionPageReqVO.getPageSize());
        tagVersionPageQuery.setTagTreeVersionCode(tagVersionPageReqVO.getVersionCode());
        tagVersionPageQuery.setTagTreeVersionName(tagVersionPageReqVO.getVersionName());
        tagVersionPageQuery.setTagTreeVersionStatus(tagVersionPageReqVO.getStatus());
        tagVersionPageQuery.setTagTreeVersionActiveStatus(tagVersionPageReqVO.getIsActive());
        PageResult<TagTreeVersionDO> tagTreeVersionPage = tagTreeVersionRepository
                .selectPageMetadata(tagVersionPageQuery);
        return new PageResult<>(tagTreeVersionPage.getList().stream()
                .map(this::convertToTagVersionRespVO).toList(), tagTreeVersionPage.getTotal());
    }

    /**
     * 审核发布申请：驳回后保留不可变历史，通过后按冻结差异原子更新当前发布投影。
     */
    private void reviewPublishRequest(TagTreeVersionDO tagTreeVersion,
                                      TagVersionReviewReqVO tagVersionReviewReqVO) {
        if (!tagVersionReviewReqVO.getApproved()) {
            tagTreeVersion.setStatus(TagTreeVersionStatusEnum.REJECTED.getCode());
            tagTreeVersion.setIsActive(TagTreeVersionActiveStatusEnum.INACTIVE.getCode());
            tagTreeVersion.setRejectReason(tagVersionReviewReqVO.getRejectReason());
            return;
        }
        TagTreeDTO tagTreeSnapshot = tagDraftManager.parseSnapshot(tagTreeVersion);
        validateTagTree(tagTreeSnapshot);
        tagUsageGuard.validatePublishedTagTreeChanges(tagDraftManager.getActiveTree(), tagTreeSnapshot);
        TagTreePublishedDiffDTO tagTreePublishedDiffDTO = requireExecutablePublishedDiff(tagTreeVersion);
        TagTreeAssembler.normalize(tagTreeSnapshot);
        tagTreeVersion.setSnapshotData(TagTreeAssembler.toJson(tagTreeSnapshot));
        // 使用审核时冻结的差异更新发布投影，审核内容和实际执行内容保持一致。
        publishCurrentTagTree(tagTreePublishedDiffDTO);
        tagTreeVersionRepository.deactivateOtherVersions(
                tagTreeVersion.getId(), TagTreeVersionStatusEnum.DEPRECATED.getCode(),
                getCurrentOperatorName());
        tagTreeVersion.setStatus(TagTreeVersionStatusEnum.PUBLISHED.getCode());
        tagTreeVersion.setIsActive(TagTreeVersionActiveStatusEnum.ACTIVE.getCode());
        tagTreeVersion.setRejectReason(null);
        tagTreeVersion.setPublishedTime(LocalDateTime.now());
    }

    /**
     * 发布表只保存当前上线投影，审核通过时严格按照 publishedDiff 增量更新。
     */
    private void publishCurrentTagTree(TagTreePublishedDiffDTO tagTreePublishedDiffDTO) {
        deleteRemovedTagDefinitions(tagTreePublishedDiffDTO.getRemoved().getTags());
        deleteRemovedTagCategories(tagTreePublishedDiffDTO.getRemoved().getCategories());
        insertAddedTagCategories(tagTreePublishedDiffDTO.getAdded().getCategories());
        updateModifiedTagCategories(tagTreePublishedDiffDTO.getModified().getCategories());
        insertAddedTagDefinitions(tagTreePublishedDiffDTO.getAdded().getTags());
        updateModifiedTagDefinitions(tagTreePublishedDiffDTO.getModified().getTags());
    }

    /** 删除标签后再删除目录，避免目录删除时仍存在当前发布标签。 */
    private void deleteRemovedTagDefinitions(List<TagDefinitionDTO> removedTagDefinitionList) {
        List<String> removedTagDefinitionCodeList = removedTagDefinitionList.stream()
                .map(TagDefinitionDTO::getTagCode).distinct().toList();
        int deletedTagDefinitionCount = tagDefinitionRepository
                .deleteByCodesPhysically(removedTagDefinitionCodeList);
        validateAffectedRowCount(deletedTagDefinitionCount, removedTagDefinitionCodeList.size());
    }

    /** 子目录优先物理删除，确保层级删除顺序确定。 */
    private void deleteRemovedTagCategories(
            List<TagTreePublishedDiffDTO.TagCategoryValue> removedTagCategoryList) {
        List<String> removedTagCategoryCodeList = removedTagCategoryList.stream()
                .sorted(Comparator.comparing(TagCategoryDTO::getLevel,
                        Comparator.nullsLast(Comparator.reverseOrder())))
                .map(TagCategoryDTO::getCategoryCode).distinct().toList();
        int deletedTagCategoryCount = tagCategoryRepository.deleteByCodesPhysically(removedTagCategoryCodeList);
        validateAffectedRowCount(deletedTagCategoryCount, removedTagCategoryCodeList.size());
    }

    /** 父目录优先插入，保证发布过程与标签树层级顺序一致。 */
    private void insertAddedTagCategories(
            List<TagTreePublishedDiffDTO.TagCategoryValue> addedTagCategoryList) {
        List<TagTreePublishedDiffDTO.TagCategoryValue> sortedAddedTagCategoryList = addedTagCategoryList.stream()
                .sorted(Comparator.comparing(TagCategoryDTO::getLevel,
                        Comparator.nullsLast(Comparator.naturalOrder())))
                .toList();
        for (TagTreePublishedDiffDTO.TagCategoryValue addedTagCategory : sortedAddedTagCategoryList) {
            if (addedTagCategory.getCategoryCode() == null) {
                throw exception(TAG_VERSION_DIFF_INVALID);
            }
            TagCategoryDO addedTagCategoryDO = convertToTagCategoryDO(addedTagCategory);
            tagCategoryRepository.insert(addedTagCategoryDO);
            if (addedTagCategoryDO.getId() == null) {
                throw exception(TAG_VERSION_DIFF_INVALID);
            }
        }
    }

    /** 目录修改使用稳定 categoryCode 定位，数据库主键不参与版本匹配。 */
    private void updateModifiedTagCategories(
            List<TagTreePublishedDiffDTO.TagCategoryModification> modifiedTagCategoryList) {
        for (TagTreePublishedDiffDTO.TagCategoryModification tagCategoryModification
                : modifiedTagCategoryList) {
            if (tagCategoryModification.getNewValue() == null
                    || !Objects.equals(tagCategoryModification.getCategoryCode(),
                    tagCategoryModification.getNewValue().getCategoryCode())) {
                throw exception(TAG_VERSION_DIFF_INVALID);
            }
            int updatedTagCategoryCount = tagCategoryRepository.updateByCode(
                    convertToTagCategoryDO(tagCategoryModification.getNewValue()));
            validateAffectedRowCount(updatedTagCategoryCount, 1);
        }
    }

    /** 新增标签在目录增量完成后批量写入。 */
    private void insertAddedTagDefinitions(List<TagDefinitionDTO> addedTagDefinitionList) {
        tagDefinitionRepository.insertBatch(addedTagDefinitionList.stream()
                .map(this::convertToTagDefinitionDO).toList());
    }

    /** 标签修改使用稳定 tagCode 定位，并通过 JSONB TypeHandler 更新值配置。 */
    private void updateModifiedTagDefinitions(
            List<TagTreePublishedDiffDTO.TagDefinitionModification> modifiedTagDefinitionList) {
        for (TagTreePublishedDiffDTO.TagDefinitionModification tagDefinitionModification
                : modifiedTagDefinitionList) {
            if (tagDefinitionModification.getNewValue() == null
                    || !Objects.equals(tagDefinitionModification.getTagCode(),
                    tagDefinitionModification.getNewValue().getTagCode())) {
                throw exception(TAG_VERSION_DIFF_INVALID);
            }
            int updatedTagDefinitionCount = tagDefinitionRepository.updateByCode(
                    convertToTagDefinitionDO(tagDefinitionModification.getNewValue()));
            validateAffectedRowCount(updatedTagDefinitionCount, 1);
        }
    }

    private TagCategoryDO convertToTagCategoryDO(TagCategoryDTO tagTreeNode) {
        TagCategoryDO tagCategory = new TagCategoryDO();
        tagCategory.setParentCategoryCode(tagTreeNode.getParentCategoryCode());
        tagCategory.setCategoryCode(tagTreeNode.getCategoryCode());
        tagCategory.setCategoryName(tagTreeNode.getCategoryName());
        tagCategory.setLevel(tagTreeNode.getLevel());
        tagCategory.setCategoryPath(tagTreeNode.getCategoryPath());
        tagCategory.setSortOrder(tagTreeNode.getSortOrder());
        tagCategory.setDescription(tagTreeNode.getDescription());
        tagCategory.setStatus(tagTreeNode.getStatus());
        tagCategory.setCreator(tagTreeNode.getCreator());
        tagCategory.setCreateTime(tagTreeNode.getCreateTime());
        tagCategory.setUpdater(tagTreeNode.getUpdater());
        tagCategory.setUpdateTime(tagTreeNode.getUpdateTime());
        return tagCategory;
    }

    private TagDefinitionDO convertToTagDefinitionDO(TagDefinitionDTO tagTreeTag) {
        TagDefinitionDO tagDefinition = new TagDefinitionDO();
        tagDefinition.setTagCode(tagTreeTag.getTagCode());
        tagDefinition.setTagName(tagTreeTag.getTagName());
        tagDefinition.setCategoryCode(tagTreeTag.getCategoryCode());
        tagDefinition.setTagPath(tagTreeTag.getTagPath());
        tagDefinition.setValueType(tagTreeTag.getValueType());
        tagDefinition.setValueConfig(tagTreeTag.getValueConfig() == null
                ? null : JsonUtils.toJsonString(tagTreeTag.getValueConfig()));
        tagDefinition.setValueUnit(tagTreeTag.getValueUnit());
        tagDefinition.setDescription(tagTreeTag.getDescription());
        tagDefinition.setStatus(tagTreeTag.getStatus());
        tagDefinition.setCreator(tagTreeTag.getCreator());
        tagDefinition.setCreateTime(tagTreeTag.getCreateTime());
        tagDefinition.setUpdater(tagTreeTag.getUpdater());
        tagDefinition.setUpdateTime(tagTreeTag.getUpdateTime());
        return tagDefinition;
    }

    /**
     * 校验冻结差异仍以当前上线版本为基线，避免错误应用过期审核数据。
     */
    private TagTreePublishedDiffDTO requireExecutablePublishedDiff(TagTreeVersionDO tagTreeVersion) {
        TagTreePublishedDiffDTO tagTreePublishedDiffDTO = tagDraftManager.getExecutablePublishedDiff(tagTreeVersion);
        TagTreeVersionDO activeTagTreeVersion = tagDraftManager.getActiveVersionMetadata();
        String activeTagTreeVersionCode = activeTagTreeVersion == null
                ? null : activeTagTreeVersion.getVersionCode();
        if (!isCompletePublishedDiff(tagTreePublishedDiffDTO)
                || !Objects.equals(activeTagTreeVersionCode, tagTreePublishedDiffDTO.getBaseVersionCode())
                || !Objects.equals(tagTreeVersion.getVersionCode(), tagTreePublishedDiffDTO.getTargetVersionCode())) {
            throw exception(TAG_VERSION_DIFF_INVALID);
        }
        return tagTreePublishedDiffDTO;
    }

    private boolean isCompletePublishedDiff(TagTreePublishedDiffDTO tagTreePublishedDiffDTO) {
        return tagTreePublishedDiffDTO != null
                && tagTreePublishedDiffDTO.getAdded() != null
                && tagTreePublishedDiffDTO.getAdded().getCategories() != null
                && tagTreePublishedDiffDTO.getAdded().getTags() != null
                && tagTreePublishedDiffDTO.getModified() != null
                && tagTreePublishedDiffDTO.getModified().getCategories() != null
                && tagTreePublishedDiffDTO.getModified().getTags() != null
                && tagTreePublishedDiffDTO.getRemoved() != null
                && tagTreePublishedDiffDTO.getRemoved().getCategories() != null
                && tagTreePublishedDiffDTO.getRemoved().getTags() != null;
    }

    private void validateAffectedRowCount(int actualAffectedRowCount, int expectedAffectedRowCount) {
        if (actualAffectedRowCount != expectedAffectedRowCount) {
            throw exception(TAG_VERSION_DIFF_INVALID);
        }
    }

    /**
     * 发布前校验目录编码、标签编码唯一性以及目录与标签互斥规则。
     */
    private void validateTagTree(TagTreeDTO tagTree) {
        // 发布级校验同时覆盖编码唯一性、目录/标签互斥和标签所属目录一致性。
        Set<String> tagCategoryCodeSet = new HashSet<>();
        Set<String> tagDefinitionCodeSet = new HashSet<>();
        for (TagCategoryDTO tagTreeNode : TagTreeAssembler.flattenNodes(tagTree)) {
            if (!tagCategoryCodeSet.add(tagTreeNode.getCategoryCode())) {
                throw exception(TAG_VERSION_STATUS_INVALID);
            }
            if (!tagTreeNode.getChildren().isEmpty() && !tagTreeNode.getTags().isEmpty()) {
                throw exception(TAG_CATEGORY_HAS_TAG);
            }
            for (TagDefinitionDTO tagTreeTag : tagTreeNode.getTags()) {
                if (!tagDefinitionCodeSet.add(tagTreeTag.getTagCode())
                        || !Objects.equals(tagTreeTag.getCategoryCode(), tagTreeNode.getCategoryCode())) {
                    throw exception(TAG_VERSION_STATUS_INVALID);
                }
            }
        }
    }

    private TagTreeVersionDO requireTagTreeVersion(String tagTreeVersionCode) {
        TagTreeVersionDO tagTreeVersion = tagTreeVersionRepository.selectByCode(tagTreeVersionCode);
        if (tagTreeVersion == null) {
            throw exception(TAG_VERSION_NOT_EXISTS);
        }
        return tagTreeVersion;
    }

    private TagVersionRespVO convertToTagVersionRespVO(TagTreeVersionDO tagTreeVersion) {
        TagVersionRespVO tagVersionRespVO = new TagVersionRespVO();
        fillTagVersionRespVO(tagVersionRespVO, tagTreeVersion);
        return tagVersionRespVO;
    }

    /** 版本列表和详情共用同一份元数据转换规则，Controller 不接触持久化对象。 */
    private void fillTagVersionRespVO(TagVersionRespVO tagVersionRespVO, TagTreeVersionDO tagTreeVersion) {
        tagVersionRespVO.setVersionCode(tagTreeVersion.getVersionCode());
        tagVersionRespVO.setVersionName(tagTreeVersion.getVersionName());
        tagVersionRespVO.setStatus(tagTreeVersion.getStatus());
        tagVersionRespVO.setRejectReason(tagTreeVersion.getRejectReason());
        tagVersionRespVO.setReviewer(tagTreeVersion.getReviewer());
        tagVersionRespVO.setReviewTime(tagTreeVersion.getReviewTime());
        tagVersionRespVO.setIsActive(tagTreeVersion.getIsActive());
        tagVersionRespVO.setDescription(tagTreeVersion.getDescription());
        tagVersionRespVO.setPublishedTime(tagTreeVersion.getPublishedTime());
        tagVersionRespVO.setCreator(tagTreeVersion.getCreator());
        tagVersionRespVO.setCreateTime(tagTreeVersion.getCreateTime());
        tagVersionRespVO.setUpdater(tagTreeVersion.getUpdater());
        tagVersionRespVO.setUpdateTime(tagTreeVersion.getUpdateTime());
    }

    private TagVersionPublishedDiffRespVO convertToTagVersionPublishedDiffRespVO(
            TagTreePublishedDiffDTO tagTreePublishedDiffDTO) {
        if (tagTreePublishedDiffDTO == null) {
            return null;
        }
        TagVersionPublishedDiffRespVO tagVersionPublishedDiffRespVO =
                new TagVersionPublishedDiffRespVO();
        tagVersionPublishedDiffRespVO.setBaseVersionCode(tagTreePublishedDiffDTO.getBaseVersionCode());
        tagVersionPublishedDiffRespVO.setTargetVersionCode(tagTreePublishedDiffDTO.getTargetVersionCode());
        tagVersionPublishedDiffRespVO.setAdded(
                convertToTagTreeChangeItemGroupRespVO(tagTreePublishedDiffDTO.getAdded()));
        tagVersionPublishedDiffRespVO.setModified(
                convertToTagTreeModifiedItemGroupRespVO(tagTreePublishedDiffDTO.getModified()));
        tagVersionPublishedDiffRespVO.setRemoved(
                convertToTagTreeChangeItemGroupRespVO(tagTreePublishedDiffDTO.getRemoved()));
        return tagVersionPublishedDiffRespVO;
    }

    private TagVersionPublishedDiffRespVO.TagTreeChangeItemGroupRespVO
            convertToTagTreeChangeItemGroupRespVO(
            TagTreePublishedDiffDTO.TagTreeChangeItemGroup tagTreeChangeItemGroup) {
        if (tagTreeChangeItemGroup == null) {
            return null;
        }
        TagVersionPublishedDiffRespVO.TagTreeChangeItemGroupRespVO tagTreeChangeItemGroupRespVO =
                new TagVersionPublishedDiffRespVO.TagTreeChangeItemGroupRespVO();
        tagTreeChangeItemGroupRespVO.setCategories(safeList(tagTreeChangeItemGroup.getCategories()).stream()
                .map(this::convertToTagCategoryValueRespVO).toList());
        tagTreeChangeItemGroupRespVO.setTags(safeList(tagTreeChangeItemGroup.getTags()).stream()
                .map(TagTreeConvert::toTagTreeTagRespVO).toList());
        return tagTreeChangeItemGroupRespVO;
    }

    private TagVersionPublishedDiffRespVO.TagTreeModifiedItemGroupRespVO
            convertToTagTreeModifiedItemGroupRespVO(
            TagTreePublishedDiffDTO.TagTreeModifiedItemGroup tagTreeModifiedItemGroup) {
        if (tagTreeModifiedItemGroup == null) {
            return null;
        }
        TagVersionPublishedDiffRespVO.TagTreeModifiedItemGroupRespVO tagTreeModifiedItemGroupRespVO =
                new TagVersionPublishedDiffRespVO.TagTreeModifiedItemGroupRespVO();
        tagTreeModifiedItemGroupRespVO.setCategories(safeList(tagTreeModifiedItemGroup.getCategories()).stream()
                .map(this::convertToTagCategoryModificationRespVO).toList());
        tagTreeModifiedItemGroupRespVO.setTags(safeList(tagTreeModifiedItemGroup.getTags()).stream()
                .map(this::convertToTagDefinitionModificationRespVO).toList());
        return tagTreeModifiedItemGroupRespVO;
    }

    private TagVersionPublishedDiffRespVO.TagCategoryModificationRespVO
            convertToTagCategoryModificationRespVO(
            TagTreePublishedDiffDTO.TagCategoryModification tagCategoryModification) {
        TagVersionPublishedDiffRespVO.TagCategoryModificationRespVO tagCategoryModificationRespVO =
                new TagVersionPublishedDiffRespVO.TagCategoryModificationRespVO();
        tagCategoryModificationRespVO.setCategoryCode(tagCategoryModification.getCategoryCode());
        tagCategoryModificationRespVO.setOldValue(
                convertToTagCategoryValueRespVO(tagCategoryModification.getOldValue()));
        tagCategoryModificationRespVO.setNewValue(
                convertToTagCategoryValueRespVO(tagCategoryModification.getNewValue()));
        return tagCategoryModificationRespVO;
    }

    private TagVersionPublishedDiffRespVO.TagDefinitionModificationRespVO
            convertToTagDefinitionModificationRespVO(
            TagTreePublishedDiffDTO.TagDefinitionModification tagDefinitionModification) {
        TagVersionPublishedDiffRespVO.TagDefinitionModificationRespVO tagDefinitionModificationRespVO =
                new TagVersionPublishedDiffRespVO.TagDefinitionModificationRespVO();
        tagDefinitionModificationRespVO.setTagCode(tagDefinitionModification.getTagCode());
        tagDefinitionModificationRespVO.setOldValue(
                TagTreeConvert.toTagTreeTagRespVO(tagDefinitionModification.getOldValue()));
        tagDefinitionModificationRespVO.setNewValue(
                TagTreeConvert.toTagTreeTagRespVO(tagDefinitionModification.getNewValue()));
        return tagDefinitionModificationRespVO;
    }

    private TagVersionPublishedDiffRespVO.TagCategoryValueRespVO convertToTagCategoryValueRespVO(
            TagTreePublishedDiffDTO.TagCategoryValue tagCategoryValue) {
        if (tagCategoryValue == null) {
            return null;
        }
        TagVersionPublishedDiffRespVO.TagCategoryValueRespVO tagCategoryValueRespVO =
                new TagVersionPublishedDiffRespVO.TagCategoryValueRespVO();
        tagCategoryValueRespVO.setParentCategoryCode(tagCategoryValue.getParentCategoryCode());
        tagCategoryValueRespVO.setCategoryCode(tagCategoryValue.getCategoryCode());
        tagCategoryValueRespVO.setCategoryName(tagCategoryValue.getCategoryName());
        tagCategoryValueRespVO.setLevel(tagCategoryValue.getLevel());
        tagCategoryValueRespVO.setCategoryPath(tagCategoryValue.getCategoryPath());
        tagCategoryValueRespVO.setSortOrder(tagCategoryValue.getSortOrder());
        tagCategoryValueRespVO.setDescription(tagCategoryValue.getDescription());
        tagCategoryValueRespVO.setStatus(tagCategoryValue.getStatus());
        tagCategoryValueRespVO.setCreator(tagCategoryValue.getCreator());
        tagCategoryValueRespVO.setCreateTime(tagCategoryValue.getCreateTime());
        tagCategoryValueRespVO.setUpdater(tagCategoryValue.getUpdater());
        tagCategoryValueRespVO.setUpdateTime(tagCategoryValue.getUpdateTime());
        tagCategoryValueRespVO.setChildren(List.of());
        tagCategoryValueRespVO.setTags(List.of());
        return tagCategoryValueRespVO;
    }

    private <T> List<T> safeList(List<T> businessObjectList) {
        return businessObjectList == null ? List.of() : businessObjectList;
    }

    /** 新版本的创建人和更新人均记录当前登录用户名称，不写入用户 ID。 */
    private void initializeTagTreeVersionAuditFields(TagTreeVersionDO tagTreeVersion) {
        String currentOperatorName = getCurrentOperatorName();
        tagTreeVersion.setCreator(currentOperatorName);
        tagTreeVersion.setUpdater(currentOperatorName);
    }

    /** 状态或内容变化时显式刷新更新人和更新时间，避免通用填充器保留旧值。 */
    private void markTagTreeVersionUpdated(TagTreeVersionDO tagTreeVersion) {
        tagTreeVersion.setUpdater(getCurrentOperatorName());
        tagTreeVersion.setUpdateTime(LocalDateTime.now());
    }

    /** 未建立登录上下文时使用空名称，阻止通用填充器回退写入登录用户 ID。 */
    private String getCurrentOperatorName() {
        String currentOperatorName = getLoginUserNickname();
        return currentOperatorName == null ? "" : currentOperatorName;
    }
}

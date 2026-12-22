package com.deepway.adc.datamini.service.support;

import com.deepway.adc.framework.common.util.json.JsonUtils;
import com.deepway.adc.datamini.service.dto.tag.TagTreeDTO;
import com.deepway.adc.datamini.convert.tag.TagTreeAssembler;
import com.deepway.adc.datamini.convert.tag.TagTreeDiffCalculator;
import com.deepway.adc.datamini.convert.tag.TagTreeWorkingPatchCalculator;
import com.deepway.adc.datamini.dal.dataobject.tag.TagCategoryDO;
import com.deepway.adc.datamini.dal.dataobject.tag.TagTreeVersionDO;
import com.deepway.adc.datamini.repository.tag.TagCategoryRepository;
import com.deepway.adc.datamini.repository.tag.TagDefinitionRepository;
import com.deepway.adc.datamini.repository.tag.TagTreeVersionRepository;
import com.deepway.adc.datamini.enums.tag.TagTreeVersionActiveStatusEnum;
import com.deepway.adc.datamini.enums.tag.TagTreeVersionStatusEnum;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Map;
import java.time.LocalDateTime;

import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;
import static com.deepway.adc.framework.security.core.util.SecurityFrameworkUtils.getLoginUserNickname;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_VERSION_ACTIVE_CONFLICT;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_VERSION_REVIEWING_LOCKED;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_VERSION_SNAPSHOT_INVALID;
import static com.deepway.adc.datamini.enums.ErrorCodeConstants.TAG_VERSION_STATUS_INVALID;
import com.deepway.adc.datamini.service.dto.tag.TagTreeDraftDiffDTO;
import com.deepway.adc.datamini.service.dto.tag.TagTreePublishedDiffDTO;

/**
 * 标签树草稿协调器。
 *
 * <p>统一负责可编辑版本选择、自动建草稿、净变更物化以及草稿与上线版本差异维护。</p>
 */
@Component
public class TagDraftManager {

    @Resource
    private TagTreeVersionRepository tagTreeVersionRepository;
    @Resource
    private TagCategoryRepository tagCategoryRepository;
    @Resource
    private TagDefinitionRepository tagDefinitionRepository;
    @Resource
    private TagTreeSnapshotCache tagTreeSnapshotCache;

    /**
     * 获取可编辑草稿；不存在时以当前上线树为基线自动创建。
     */
    public synchronized DraftContext getOrCreateEditableDraft() {
        // 锁定版本状态后再判断审核状态，防止并发请求绕过待审核写锁。
        tagTreeVersionRepository.lockVersionState();
        ensureNoPendingReview();
        TagTreeVersionDO editableTagTreeVersion = tagTreeVersionRepository.selectLatestByStatusesForUpdate(
                List.of(TagTreeVersionStatusEnum.DRAFT.getCode()));
        ensureNoPendingReview();
        if (editableTagTreeVersion == null) {
            editableTagTreeVersion = createAutomaticDraft();
        }
        return new DraftContext(editableTagTreeVersion, parseSnapshot(editableTagTreeVersion));
    }

    /**
     * 保存草稿相对固定基线的净变更，并持续重算它与当前上线树之间的审核差异。
     *
     * <p>普通编辑不改写 snapshot_data，避免万级标签树每次修改都产生整段 JSON 写放大。</p>
     */
    public void saveDraft(TagTreeVersionDO tagTreeVersion, TagTreeDTO tagTree) {
        if (!TagTreeVersionStatusEnum.DRAFT.getCode().equals(tagTreeVersion.getStatus())) {
            throw exception(TAG_VERSION_STATUS_INVALID);
        }
        tagTree.setVersionCode(tagTreeVersion.getVersionCode());
        TagTreeAssembler.normalize(tagTree);
        TagTreeDTO baseTagTreeSnapshot = parseBaseSnapshot(tagTreeVersion);
        tagTreeVersion.setDiffData(buildDraftDiffDataJson(baseTagTreeSnapshot, tagTree));
        markTagTreeVersionUpdated(tagTreeVersion);
        tagTreeVersionRepository.update(tagTreeVersion);
        tagTreeSnapshotCache.put(tagTreeVersion, tagTree);
    }

    /**
     * 提交审核前把草稿净变更压缩为新的完整快照，审核期间只读取不可变快照。
     */
    public void compactDraft(TagTreeVersionDO tagTreeVersion, TagTreeDTO tagTree) {
        tagTree.setVersionCode(tagTreeVersion.getVersionCode());
        TagTreeAssembler.normalize(tagTree);
        tagTreeVersion.setSnapshotData(TagTreeAssembler.toJson(tagTree));
        tagTreeVersion.setDiffData(buildDraftDiffDataJson(tagTree, tagTree));
        markTagTreeVersionUpdated(tagTreeVersion);
        tagTreeVersionRepository.update(tagTreeVersion);
        tagTreeSnapshotCache.put(tagTreeVersion, tagTree);
    }

    /**
     * 获取当前非上线变更版本。
     *
     * <p>当前上线版本申请下线时也处于待审核状态，但仍属于上线版本，不作为标签树结构变更返回。</p>
     */
    public TagTreeVersionDO getCurrentChangeVersion() {
        return tagTreeVersionRepository.selectLatestInactiveByStatuses(List.of(
                TagTreeVersionStatusEnum.DRAFT.getCode(), TagTreeVersionStatusEnum.PENDING_REVIEW.getCode()));
    }

    /**
     * 查询当前变更版本元数据，不读取版本 JSON 大字段。
     */
    public TagTreeVersionDO getCurrentChangeVersionMetadata() {
        return tagTreeVersionRepository.selectLatestInactiveMetadataByStatuses(List.of(
                TagTreeVersionStatusEnum.DRAFT.getCode(), TagTreeVersionStatusEnum.PENDING_REVIEW.getCode()));
    }

    /**
     * 获取当前变更标签树；不存在当前变更时返回空。
     */
    public TagTreeDTO getCurrentChangeTree() {
        TagTreeVersionDO currentChangeTagTreeVersion = getCurrentChangeVersion();
        return currentChangeTagTreeVersion == null ? null : parseSnapshot(currentChangeTagTreeVersion);
    }

    /**
     * 获取当前上线树；无有效版本记录时从当前发布表构建。
     */
    public TagTreeDTO getActiveTree() {
        TagTreeVersionDO activeTagTreeVersion = getActiveVersion();
        if (activeTagTreeVersion != null && activeTagTreeVersion.getSnapshotData() != null
                && !activeTagTreeVersion.getSnapshotData().isBlank()) {
            return parseSnapshot(activeTagTreeVersion);
        }
        return TagTreeAssembler.build(activeTagTreeVersion == null ? null : activeTagTreeVersion.getVersionCode(),
                tagCategoryRepository.selectAll(), tagDefinitionRepository.selectAll());
    }

    /**
     * 获取当前上线树的只读查询入口，先按元数据定位版本，不读取版本 JSON 大字段。
     *
     * <p>只有两级缓存都未命中时才补查完整版本行，避免每次查询都整行拉取万级 JSON。</p>
     */
    public TagTreeDTO getPublishedTree() {
        TagTreeVersionDO activeTagTreeVersion = getActiveVersionMetadata();
        if (activeTagTreeVersion == null) {
            return TagTreeAssembler.build(null, tagCategoryRepository.selectAll(), tagDefinitionRepository.selectAll());
        }
        try {
            TagTreeDTO materializedTagTree = tagTreeSnapshotCache.get(activeTagTreeVersion,
                    () -> materializeSnapshot(loadCompleteTagTreeVersion(activeTagTreeVersion))).tagTreeSnapshot();
            return TagTreeAssembler.deepCopy(materializedTagTree);
        } catch (RuntimeException runtimeException) {
            throw exception(TAG_VERSION_SNAPSHOT_INVALID);
        }
    }

    /**
     * 获取唯一的当前上线版本，并拦截脏数据造成的多上线冲突。
     */
    public TagTreeVersionDO getActiveVersion() {
        List<TagTreeVersionDO> activeTagTreeVersionList = tagTreeVersionRepository.selectActive();
        if (activeTagTreeVersionList.size() > 1) {
            throw exception(TAG_VERSION_ACTIVE_CONFLICT);
        }
        return activeTagTreeVersionList.isEmpty() ? null : activeTagTreeVersionList.get(0);
    }

    /**
     * 查询唯一上线版本元数据，不读取版本 JSON 大字段。
     */
    public TagTreeVersionDO getActiveVersionMetadata() {
        List<TagTreeVersionDO> activeTagTreeVersionList = tagTreeVersionRepository.selectActiveMetadata();
        if (activeTagTreeVersionList.size() > 1) {
            throw exception(TAG_VERSION_ACTIVE_CONFLICT);
        }
        return activeTagTreeVersionList.isEmpty() ? null : activeTagTreeVersionList.get(0);
    }

    /**
     * 获取可变的完整版本树副本。
     *
     * <p>缓存中保存只读物化树，返回深拷贝以防业务编辑直接污染共享缓存。</p>
     */
    public TagTreeDTO parseSnapshot(TagTreeVersionDO tagTreeVersion) {
        try {
            TagTreeDTO materializedTagTree = tagTreeSnapshotCache.get(tagTreeVersion,
                    () -> materializeSnapshot(tagTreeVersion)).tagTreeSnapshot();
            return TagTreeAssembler.deepCopy(materializedTagTree);
        } catch (RuntimeException runtimeException) {
            throw exception(TAG_VERSION_SNAPSHOT_INVALID);
        }
    }

    /**
     * 获取版本快照只读索引，目录分层和标签分页查询不再遍历整棵树。
     */
    public TagTreeSnapshotIndex getSnapshotIndex(TagTreeVersionDO tagTreeVersion) {
        try {
            return tagTreeSnapshotCache.get(tagTreeVersion,
                    () -> materializeSnapshot(loadCompleteTagTreeVersion(tagTreeVersion))).tagTreeSnapshotIndex();
        } catch (RuntimeException runtimeException) {
            throw exception(TAG_VERSION_SNAPSHOT_INVALID);
        }
    }

    /**
     * 读取审核通过后可以直接执行的强类型发布差异。
     */
    public TagTreePublishedDiffDTO getExecutablePublishedDiff(TagTreeVersionDO tagTreeVersion) {
        TagTreeDraftDiffDTO tagTreeDraftDiffDTO = parseDraftDiffData(tagTreeVersion.getDiffData());
        return tagTreeDraftDiffDTO == null ? null : tagTreeDraftDiffDTO.getPublishedDiff();
    }

    /**
     * 待审核期间禁止任何目录、标签或版本草稿写操作。
     */
    public void ensureNoPendingReview() {
        if (tagTreeVersionRepository.countByStatus(TagTreeVersionStatusEnum.PENDING_REVIEW.getCode()) > 0) {
            throw exception(TAG_VERSION_REVIEWING_LOCKED);
        }
    }

    /**
     * 首次目录或标签写操作自动创建草稿，调用方无须提前显式创建版本。
     */
    private TagTreeVersionDO createAutomaticDraft() {
        String tagTreeVersionCode = TagTreeVersionCodeGenerator.nextVersionCode(
                tagTreeVersionRepository.selectVersionCodes());
        TagTreeDTO tagTreeSnapshot = TagTreeAssembler.deepCopy(getDraftSeedTree());
        tagTreeSnapshot.setVersionCode(tagTreeVersionCode);
        TagTreeVersionDO tagTreeVersion = new TagTreeVersionDO();
        tagTreeVersion.setVersionCode(tagTreeVersionCode);
        tagTreeVersion.setVersionName("标签树-" + tagTreeVersionCode);
        tagTreeVersion.setDescription("");
        tagTreeVersion.setStatus(TagTreeVersionStatusEnum.DRAFT.getCode());
        tagTreeVersion.setIsActive(TagTreeVersionActiveStatusEnum.INACTIVE.getCode());
        tagTreeVersion.setSnapshotData(TagTreeAssembler.toJson(tagTreeSnapshot));
        tagTreeVersion.setDiffData(buildDraftDiffDataJson(tagTreeSnapshot, tagTreeSnapshot));
        initializeTagTreeVersionAuditFields(tagTreeVersion);
        tagTreeVersionRepository.insert(tagTreeVersion);
        return tagTreeVersion;
    }

    /**
     * 按上线快照、发布投影的优先级选择自动草稿基线。
     *
     * <p>草稿读接口在无变更版本时复用同一基线，保证读到的草稿和写路径自动建草稿的基线一致。</p>
     */
    public TagTreeDTO getDraftSeedTree() {
        // 历史版本只能通过回滚恢复，普通编辑不会隐式继承驳回或废弃快照。
        TagTreeVersionDO activeTagTreeVersion = getActiveVersion();
        if (activeTagTreeVersion != null) {
            return parseSnapshot(activeTagTreeVersion);
        }
        List<TagCategoryDO> publishedTagCategoryList = tagCategoryRepository.selectAll();
        if (!publishedTagCategoryList.isEmpty()) {
            return TagTreeAssembler.build(
                    null, publishedTagCategoryList, tagDefinitionRepository.selectAll());
        }
        return TagTreeAssembler.empty();
    }

    /**
     * 在完整基线 snapshot_data 上应用 workingPatch，恢复当前草稿树。
     */
    private TagTreeDTO materializeSnapshot(TagTreeVersionDO tagTreeVersion) {
        TagTreeDTO baseTagTreeSnapshot = parseBaseSnapshot(tagTreeVersion);
        TagTreeDraftDiffDTO tagTreeDraftDiffDTO = parseDraftDiffData(tagTreeVersion.getDiffData());
        if (tagTreeDraftDiffDTO == null || tagTreeDraftDiffDTO.getWorkingPatch() == null) {
            return baseTagTreeSnapshot;
        }
        TagTreeDTO materializedTagTree = TagTreeWorkingPatchCalculator.apply(
                baseTagTreeSnapshot, tagTreeDraftDiffDTO.getWorkingPatch());
        materializedTagTree.setVersionCode(tagTreeVersion.getVersionCode());
        return materializedTagTree;
    }

    /**
     * 分层查询通常只传入版本元数据；只有缓存未命中时才补查 JSON 大字段。
     */
    private TagTreeVersionDO loadCompleteTagTreeVersion(TagTreeVersionDO tagTreeVersion) {
        if (tagTreeVersion.getSnapshotData() != null && !tagTreeVersion.getSnapshotData().isBlank()) {
            return tagTreeVersion;
        }
        TagTreeVersionDO completeTagTreeVersion = tagTreeVersionRepository.selectById(tagTreeVersion.getId());
        if (completeTagTreeVersion == null) {
            throw exception(TAG_VERSION_SNAPSHOT_INVALID);
        }
        return completeTagTreeVersion;
    }

    /**
     * 只解析固定基线，不应用草稿净变更。
     */
    private TagTreeDTO parseBaseSnapshot(TagTreeVersionDO tagTreeVersion) {
        if (tagTreeVersion.getSnapshotData() == null || tagTreeVersion.getSnapshotData().isBlank()) {
            throw exception(TAG_VERSION_SNAPSHOT_INVALID);
        }
        TagTreeDTO baseTagTreeSnapshot = TagTreeAssembler.parse(tagTreeVersion.getSnapshotData());
        if (baseTagTreeSnapshot == null || baseTagTreeSnapshot.getTree() == null) {
            throw exception(TAG_VERSION_SNAPSHOT_INVALID);
        }
        return baseTagTreeSnapshot;
    }

    /**
     * 同时保存服务端物化所需的 workingPatch 和审核展示所需的 publishedDiff。
     */
    private String buildDraftDiffDataJson(TagTreeDTO baseTagTreeSnapshot, TagTreeDTO currentTagTree) {
        TagTreeDraftDiffDTO tagTreeDraftDiffDTO = new TagTreeDraftDiffDTO();
        tagTreeDraftDiffDTO.setWorkingPatch(
                TagTreeWorkingPatchCalculator.calculate(baseTagTreeSnapshot, currentTagTree));
        tagTreeDraftDiffDTO.setPublishedDiff(TagTreeDiffCalculator.calculate(getActiveTree(), currentTagTree));
        return JsonUtils.toJsonString(tagTreeDraftDiffDTO);
    }

    /**
     * 识别新差异结构；旧版本只有发布差异时返回空，由兼容逻辑直接读取旧 JSON。
     */
    private TagTreeDraftDiffDTO parseDraftDiffData(String tagTreeDiffDataJson) {
        if (tagTreeDiffDataJson == null || tagTreeDiffDataJson.isBlank()) {
            return null;
        }
        Map<?, ?> tagTreeDiffDataMap = JsonUtils.parseObject(tagTreeDiffDataJson, Map.class);
        if (tagTreeDiffDataMap == null || !tagTreeDiffDataMap.containsKey("workingPatch")) {
            return null;
        }
        return JsonUtils.parseObject(tagTreeDiffDataJson, TagTreeDraftDiffDTO.class);
    }

    /** 自动草稿的创建人和更新人均记录当前登录用户名称。 */
    private void initializeTagTreeVersionAuditFields(TagTreeVersionDO tagTreeVersion) {
        String currentOperatorName = getCurrentOperatorName();
        tagTreeVersion.setCreator(currentOperatorName);
        tagTreeVersion.setUpdater(currentOperatorName);
    }

    /** 草稿内容变化时显式刷新更新人和更新时间，避免保留上一次操作信息。 */
    private void markTagTreeVersionUpdated(TagTreeVersionDO tagTreeVersion) {
        tagTreeVersion.setUpdater(getCurrentOperatorName());
        tagTreeVersion.setUpdateTime(LocalDateTime.now());
    }

    /** 未建立登录上下文时使用空名称，阻止通用填充器回退写入登录用户 ID。 */
    private String getCurrentOperatorName() {
        String currentOperatorName = getLoginUserNickname();
        return currentOperatorName == null ? "" : currentOperatorName;
    }

    /**
     * 一次草稿编辑所需的版本元数据和可变树快照。
     */
    public record DraftContext(TagTreeVersionDO tagTreeVersion, TagTreeDTO tagTree) {
    }
}

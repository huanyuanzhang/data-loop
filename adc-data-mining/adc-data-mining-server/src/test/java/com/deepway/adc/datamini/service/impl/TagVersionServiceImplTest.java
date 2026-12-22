package com.deepway.adc.datamini.service.impl;

import com.deepway.adc.datamini.controller.vo.tag.TagVersionDetailRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagVersionRespVO;
import com.deepway.adc.datamini.controller.vo.tag.TagVersionReviewReqVO;
import com.deepway.adc.datamini.controller.vo.tag.TagVersionRollbackReqVO;
import com.deepway.adc.datamini.dal.dataobject.tag.TagCategoryDO;
import com.deepway.adc.datamini.dal.dataobject.tag.TagDefinitionDO;
import com.deepway.adc.datamini.dal.dataobject.tag.TagTreeVersionDO;
import com.deepway.adc.datamini.repository.tag.TagCategoryRepository;
import com.deepway.adc.datamini.repository.tag.TagDefinitionRepository;
import com.deepway.adc.datamini.repository.tag.TagTreeVersionRepository;
import com.deepway.adc.datamini.enums.tag.TagTreeVersionActiveStatusEnum;
import com.deepway.adc.datamini.enums.tag.TagTreeVersionStatusEnum;
import com.deepway.adc.datamini.service.support.TagDraftManager;
import com.deepway.adc.datamini.service.dto.tag.TagTreePublishedDiffDTO;
import com.deepway.adc.datamini.service.dto.tag.TagDefinitionDTO;
import com.deepway.adc.datamini.service.dto.tag.TagTreeDTO;
import org.junit.jupiter.api.Test;

import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

/**
 * 标签树发布投影增量更新回归测试。
 */
class TagVersionServiceImplTest {

    @Test
    void shouldApplyOnlyFrozenPublishedDiff() throws Exception {
        RecordingTagCategoryRepository tagCategoryRepository = new RecordingTagCategoryRepository();
        tagCategoryRepository.publishedTagCategoryList.add(
                createPublishedTagCategory(100L, "cate_published_parent"));
        RecordingTagDefinitionRepository tagDefinitionRepository = new RecordingTagDefinitionRepository();
        TagVersionServiceImpl tagVersionService = new TagVersionServiceImpl();
        setField(tagVersionService, "tagCategoryRepository", tagCategoryRepository);
        setField(tagVersionService, "tagDefinitionRepository", tagDefinitionRepository);

        TagTreePublishedDiffDTO tagTreePublishedDiffDTO = createPublishedDiff();
        Method publishCurrentTagTreeMethod = TagVersionServiceImpl.class.getDeclaredMethod(
                "publishCurrentTagTree", TagTreePublishedDiffDTO.class);
        publishCurrentTagTreeMethod.setAccessible(true);
        publishCurrentTagTreeMethod.invoke(tagVersionService, tagTreePublishedDiffDTO);

        assertEquals(List.of("cate_removed"), tagCategoryRepository.deletedTagCategoryCodeList);
        assertEquals(List.of("tag_removed"), tagDefinitionRepository.deletedTagDefinitionCodeList);
        assertEquals(List.of("cate_added", "cate_added_child"),
                tagCategoryRepository.insertedTagCategoryList.stream()
                .map(TagCategoryDO::getCategoryCode).toList());
        assertEquals("cate_published_parent",
                tagCategoryRepository.insertedTagCategoryList.get(0).getParentCategoryCode());
        assertEquals(200L, tagCategoryRepository.insertedTagCategoryList.get(0).getId());
        assertEquals("cate_added",
                tagCategoryRepository.insertedTagCategoryList.get(1).getParentCategoryCode());
        assertEquals(201L, tagCategoryRepository.insertedTagCategoryList.get(1).getId());
        assertEquals(List.of("cate_modified"), tagCategoryRepository.updatedTagCategoryList.stream()
                .map(TagCategoryDO::getCategoryCode).toList());
        assertEquals(List.of("tag_added"), tagDefinitionRepository.insertedTagDefinitionList.stream()
                .map(TagDefinitionDO::getTagCode).toList());
        assertEquals(List.of("tag_modified"), tagDefinitionRepository.updatedTagDefinitionList.stream()
                .map(TagDefinitionDO::getTagCode).toList());
    }

    @Test
    void shouldReturnVersionDetailWithPublishedDiff() throws Exception {
        TagTreePublishedDiffDTO tagTreePublishedDiffDTO = createPublishedDiff();
        TagTreeVersionDO tagTreeVersion = new TagTreeVersionDO();
        tagTreeVersion.setId(10L);
        tagTreeVersion.setVersionCode("v1.0.1");
        tagTreeVersion.setVersionName("标签树-v1.0.1");
        tagTreeVersion.setStatus(1);
        tagTreeVersion.setIsActive(0);
        tagTreeVersion.setDescription("审核版本详情");
        tagTreeVersion.setSnapshotData("{}");

        TagTreeDTO tagTreeSnapshot = new TagTreeDTO();
        tagTreeSnapshot.setTotalCategories(3);
        tagTreeSnapshot.setTotalTags(4);
        TagVersionServiceImpl tagVersionService = new TagVersionServiceImpl();
        setField(tagVersionService, "tagTreeVersionRepository",
                new StubTagTreeVersionRepository(tagTreeVersion));
        setField(tagVersionService, "tagDraftManager",
                new StubTagDraftManager(tagTreeSnapshot, tagTreePublishedDiffDTO));

        TagVersionDetailRespVO tagVersionDetailRespVO =
                tagVersionService.getVersionDetail("v1.0.1");

        assertEquals("v1.0.1", tagVersionDetailRespVO.getVersionCode());
        assertEquals("标签树-v1.0.1", tagVersionDetailRespVO.getVersionName());
        assertEquals(3, tagVersionDetailRespVO.getTotalCategories());
        assertEquals(4, tagVersionDetailRespVO.getTotalTags());
        assertEquals("v1.0.0", tagVersionDetailRespVO.getPublishedDiff().getBaseVersionCode());
        assertEquals("cate_added", tagVersionDetailRespVO.getPublishedDiff().getAdded()
                .getCategories().get(0).getCategoryCode());
        assertEquals("修改后标签", tagVersionDetailRespVO.getPublishedDiff().getModified()
                .getTags().get(0).getNewValue().getTagName());
    }

    @Test
    void shouldCreateRollbackDraftWithGeneratedVersionMetadata() throws Exception {
        TagTreeVersionDO targetTagTreeVersion = new TagTreeVersionDO();
        targetTagTreeVersion.setId(10L);
        targetTagTreeVersion.setVersionCode("v1.0.0");
        targetTagTreeVersion.setStatus(TagTreeVersionStatusEnum.DEPRECATED.getCode());
        targetTagTreeVersion.setSnapshotData("{}");
        TagTreeDTO targetTagTreeSnapshot = new TagTreeDTO();
        targetTagTreeSnapshot.setTree(new ArrayList<>());
        TagVersionServiceImpl tagVersionService = new TagVersionServiceImpl();
        setField(tagVersionService, "tagTreeVersionRepository",
                new StubTagTreeVersionRepository(targetTagTreeVersion));
        setField(tagVersionService, "tagDraftManager",
                new StubTagDraftManager(targetTagTreeSnapshot, null));
        TagVersionRollbackReqVO tagVersionRollbackReqVO = new TagVersionRollbackReqVO();
        tagVersionRollbackReqVO.setTargetVersionCode("v1.0.0");

        TagVersionRespVO rollbackTagVersion = tagVersionService.rollback(tagVersionRollbackReqVO);

        assertEquals("v1.0.2", rollbackTagVersion.getVersionCode());
        assertEquals("标签树-v1.0.2", rollbackTagVersion.getVersionName());
        assertEquals("恢复版本 v1.0.0", rollbackTagVersion.getDescription());
        assertEquals(TagTreeVersionStatusEnum.DRAFT.getCode(), rollbackTagVersion.getStatus());
    }

    @Test
    void shouldRejectSubmitFromRejectedHistory() throws Exception {
        TagTreeVersionDO rejectedTagTreeVersion = new TagTreeVersionDO();
        rejectedTagTreeVersion.setVersionCode("v1.0.1");
        rejectedTagTreeVersion.setStatus(TagTreeVersionStatusEnum.REJECTED.getCode());
        TagVersionServiceImpl tagVersionService = new TagVersionServiceImpl();
        setField(tagVersionService, "tagTreeVersionRepository",
                new StubTagTreeVersionRepository(rejectedTagTreeVersion));
        setField(tagVersionService, "tagDraftManager", new StubTagDraftManager(null, null));

        assertThrows(RuntimeException.class, () -> tagVersionService.submitReview("v1.0.1"));
    }

    @Test
    void shouldRejectRollbackFromPublishedVersion() throws Exception {
        TagTreeVersionDO publishedTagTreeVersion = new TagTreeVersionDO();
        publishedTagTreeVersion.setVersionCode("v1.0.1");
        publishedTagTreeVersion.setStatus(TagTreeVersionStatusEnum.PUBLISHED.getCode());
        TagVersionServiceImpl tagVersionService = new TagVersionServiceImpl();
        setField(tagVersionService, "tagTreeVersionRepository",
                new StubTagTreeVersionRepository(publishedTagTreeVersion));
        setField(tagVersionService, "tagDraftManager", new StubTagDraftManager(null, null));
        TagVersionRollbackReqVO tagVersionRollbackReqVO = new TagVersionRollbackReqVO();
        tagVersionRollbackReqVO.setTargetVersionCode("v1.0.1");

        assertThrows(RuntimeException.class, () -> tagVersionService.rollback(tagVersionRollbackReqVO));
    }

    @Test
    void shouldRejectReviewForActiveVersion() throws Exception {
        TagTreeVersionDO activePendingTagTreeVersion = new TagTreeVersionDO();
        activePendingTagTreeVersion.setVersionCode("v1.0.1");
        activePendingTagTreeVersion.setStatus(TagTreeVersionStatusEnum.PENDING_REVIEW.getCode());
        activePendingTagTreeVersion.setIsActive(TagTreeVersionActiveStatusEnum.ACTIVE.getCode());
        TagVersionReviewReqVO tagVersionReviewReqVO = new TagVersionReviewReqVO();
        tagVersionReviewReqVO.setVersionCode("v1.0.1");
        tagVersionReviewReqVO.setApproved(true);
        TagVersionServiceImpl tagVersionService = new TagVersionServiceImpl();
        setField(tagVersionService, "tagTreeVersionRepository",
                new StubTagTreeVersionRepository(activePendingTagTreeVersion));

        assertThrows(RuntimeException.class, () -> tagVersionService.reviewVersion(tagVersionReviewReqVO));
    }

    @Test
    void shouldKeepRejectedPublishRequestAsImmutableHistory() throws Exception {
        TagTreeVersionDO pendingPublishTagTreeVersion = new TagTreeVersionDO();
        pendingPublishTagTreeVersion.setStatus(TagTreeVersionStatusEnum.PENDING_REVIEW.getCode());
        TagVersionReviewReqVO tagVersionReviewReqVO = new TagVersionReviewReqVO();
        tagVersionReviewReqVO.setApproved(false);
        tagVersionReviewReqVO.setRejectReason("目录层级不符合规范");
        TagVersionServiceImpl tagVersionService = new TagVersionServiceImpl();
        Method reviewPublishRequestMethod = TagVersionServiceImpl.class.getDeclaredMethod(
                "reviewPublishRequest", TagTreeVersionDO.class, TagVersionReviewReqVO.class);
        reviewPublishRequestMethod.setAccessible(true);

        reviewPublishRequestMethod.invoke(
                tagVersionService, pendingPublishTagTreeVersion, tagVersionReviewReqVO);

        assertEquals(TagTreeVersionStatusEnum.REJECTED.getCode(), pendingPublishTagTreeVersion.getStatus());
        assertEquals("目录层级不符合规范", pendingPublishTagTreeVersion.getRejectReason());
        assertEquals(TagTreeVersionActiveStatusEnum.INACTIVE.getCode(),
                pendingPublishTagTreeVersion.getIsActive());
    }

    private TagTreePublishedDiffDTO createPublishedDiff() {
        TagTreePublishedDiffDTO tagTreePublishedDiffDTO = new TagTreePublishedDiffDTO();
        tagTreePublishedDiffDTO.setBaseVersionCode("v1.0.0");
        tagTreePublishedDiffDTO.setTargetVersionCode("v1.0.1");
        tagTreePublishedDiffDTO.setAdded(createTagTreeChangeItemGroup());
        tagTreePublishedDiffDTO.setModified(createTagTreeModifiedItemGroup());
        tagTreePublishedDiffDTO.setRemoved(createTagTreeChangeItemGroup());
        tagTreePublishedDiffDTO.getRemoved().getCategories().add(
                createTagCategory("cate_removed", "已删除目录", 2));
        tagTreePublishedDiffDTO.getRemoved().getTags().add(
                createTagDefinition("tag_removed", "已删除标签", "cate_removed"));
        tagTreePublishedDiffDTO.getAdded().getCategories().add(
                createTagCategory("cate_added", "新增目录", 2,
                        "cate_published_parent"));
        tagTreePublishedDiffDTO.getAdded().getCategories().add(
                createTagCategory("cate_added_child", "新增子目录", 3,
                        "cate_added"));
        tagTreePublishedDiffDTO.getAdded().getTags().add(
                createTagDefinition("tag_added", "新增标签", "cate_added"));

        TagTreePublishedDiffDTO.TagCategoryModification categoryModification =
                new TagTreePublishedDiffDTO.TagCategoryModification();
        categoryModification.setCategoryCode("cate_modified");
        categoryModification.setOldValue(createTagCategory("cate_modified", "修改前目录", 1));
        categoryModification.setNewValue(createTagCategory("cate_modified", "修改后目录", 1));
        tagTreePublishedDiffDTO.getModified().getCategories().add(categoryModification);

        TagTreePublishedDiffDTO.TagDefinitionModification tagModification =
                new TagTreePublishedDiffDTO.TagDefinitionModification();
        tagModification.setTagCode("tag_modified");
        tagModification.setOldValue(
                createTagDefinition("tag_modified", "修改前标签", "cate_modified"));
        tagModification.setNewValue(
                createTagDefinition("tag_modified", "修改后标签", "cate_modified"));
        tagTreePublishedDiffDTO.getModified().getTags().add(tagModification);
        return tagTreePublishedDiffDTO;
    }

    private TagTreePublishedDiffDTO.TagTreeChangeItemGroup createTagTreeChangeItemGroup() {
        TagTreePublishedDiffDTO.TagTreeChangeItemGroup tagTreeChangeItemGroup =
                new TagTreePublishedDiffDTO.TagTreeChangeItemGroup();
        tagTreeChangeItemGroup.setCategories(new ArrayList<>());
        tagTreeChangeItemGroup.setTags(new ArrayList<>());
        return tagTreeChangeItemGroup;
    }

    private TagTreePublishedDiffDTO.TagTreeModifiedItemGroup createTagTreeModifiedItemGroup() {
        TagTreePublishedDiffDTO.TagTreeModifiedItemGroup tagTreeModifiedItemGroup =
                new TagTreePublishedDiffDTO.TagTreeModifiedItemGroup();
        tagTreeModifiedItemGroup.setCategories(new ArrayList<>());
        tagTreeModifiedItemGroup.setTags(new ArrayList<>());
        return tagTreeModifiedItemGroup;
    }

    private TagTreePublishedDiffDTO.TagCategoryValue createTagCategory(
            String tagCategoryCode,
            String tagCategoryName, Integer tagCategoryLevel) {
        return createTagCategory(tagCategoryCode, tagCategoryName, tagCategoryLevel, "");
    }

    private TagTreePublishedDiffDTO.TagCategoryValue createTagCategory(
            String tagCategoryCode, String tagCategoryName,
            Integer tagCategoryLevel, String parentTagCategoryCode) {
        TagTreePublishedDiffDTO.TagCategoryValue tagTreeNode =
                new TagTreePublishedDiffDTO.TagCategoryValue();
        tagTreeNode.setCategoryCode(tagCategoryCode);
        tagTreeNode.setCategoryName(tagCategoryName);
        tagTreeNode.setLevel(tagCategoryLevel);
        tagTreeNode.setCategoryPath(tagCategoryCode);
        tagTreeNode.setParentCategoryCode(parentTagCategoryCode);
        tagTreeNode.setSortOrder(0);
        tagTreeNode.setStatus(1);
        tagTreeNode.setChildren(new ArrayList<>());
        tagTreeNode.setTags(new ArrayList<>());
        return tagTreeNode;
    }

    private TagCategoryDO createPublishedTagCategory(Long tagCategoryId, String tagCategoryCode) {
        TagCategoryDO tagCategory = new TagCategoryDO();
        tagCategory.setId(tagCategoryId);
        tagCategory.setCategoryCode(tagCategoryCode);
        return tagCategory;
    }

    private TagDefinitionDTO createTagDefinition(String tagDefinitionCode,
                                                  String tagDefinitionName, String tagCategoryCode) {
        TagDefinitionDTO tagTreeTag = new TagDefinitionDTO();
        tagTreeTag.setTagCode(tagDefinitionCode);
        tagTreeTag.setTagName(tagDefinitionName);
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

    private static final class RecordingTagCategoryRepository extends TagCategoryRepository {

        private final List<String> deletedTagCategoryCodeList = new ArrayList<>();
        private final List<TagCategoryDO> publishedTagCategoryList = new ArrayList<>();
        private final List<TagCategoryDO> insertedTagCategoryList = new ArrayList<>();
        private final List<TagCategoryDO> updatedTagCategoryList = new ArrayList<>();
        private long nextGeneratedTagCategoryId = 200L;

        @Override
        public List<TagCategoryDO> selectAll() {
            return publishedTagCategoryList;
        }

        @Override
        public int deleteByCodesPhysically(List<String> tagCategoryCodeList) {
            deletedTagCategoryCodeList.addAll(tagCategoryCodeList);
            return tagCategoryCodeList.size();
        }

        @Override
        public void insert(TagCategoryDO tagCategory) {
            tagCategory.setId(nextGeneratedTagCategoryId++);
            insertedTagCategoryList.add(tagCategory);
        }

        @Override
        public int updateByCode(TagCategoryDO tagCategory) {
            updatedTagCategoryList.add(tagCategory);
            return 1;
        }

    }

    private static final class RecordingTagDefinitionRepository extends TagDefinitionRepository {

        private final List<String> deletedTagDefinitionCodeList = new ArrayList<>();
        private final List<TagDefinitionDO> insertedTagDefinitionList = new ArrayList<>();
        private final List<TagDefinitionDO> updatedTagDefinitionList = new ArrayList<>();

        @Override
        public int deleteByCodesPhysically(List<String> tagDefinitionCodeList) {
            deletedTagDefinitionCodeList.addAll(tagDefinitionCodeList);
            return tagDefinitionCodeList.size();
        }

        @Override
        public void insertBatch(List<TagDefinitionDO> tagDefinitionList) {
            insertedTagDefinitionList.addAll(tagDefinitionList);
        }

        @Override
        public int updateByCode(TagDefinitionDO tagDefinition) {
            updatedTagDefinitionList.add(tagDefinition);
            return 1;
        }

    }

    private static final class StubTagTreeVersionRepository extends TagTreeVersionRepository {

        private final TagTreeVersionDO tagTreeVersion;

        private StubTagTreeVersionRepository(TagTreeVersionDO tagTreeVersion) {
            this.tagTreeVersion = tagTreeVersion;
        }

        @Override
        public TagTreeVersionDO selectByCode(String tagTreeVersionCode) {
            return tagTreeVersion;
        }

        @Override
        public void lockVersionState() {
            // Service 单元测试不访问数据库行锁。
        }

        @Override
        public TagTreeVersionDO selectLatestByStatuses(Collection<Integer> tagTreeVersionStatusCollection) {
            return null;
        }

        @Override
        public List<String> selectVersionCodes() {
            return List.of("v1.0.0", "v1.0.1");
        }

        @Override
        public void insert(TagTreeVersionDO tagTreeVersion) {
            tagTreeVersion.setId(11L);
        }
    }

    private static final class StubTagDraftManager extends TagDraftManager {

        private final TagTreeDTO tagTreeSnapshot;
        private final TagTreePublishedDiffDTO tagTreePublishedDiffDTO;

        private StubTagDraftManager(
                TagTreeDTO tagTreeSnapshot, TagTreePublishedDiffDTO tagTreePublishedDiffDTO) {
            this.tagTreeSnapshot = tagTreeSnapshot;
            this.tagTreePublishedDiffDTO = tagTreePublishedDiffDTO;
        }

        @Override
        public TagTreeDTO parseSnapshot(TagTreeVersionDO tagTreeVersion) {
            return tagTreeSnapshot;
        }

        @Override
        public TagTreePublishedDiffDTO getExecutablePublishedDiff(TagTreeVersionDO tagTreeVersion) {
            return tagTreePublishedDiffDTO;
        }

        @Override
        public void ensureNoPendingReview() {
            // Service 单元测试固定为不存在待审核版本。
        }

        @Override
        public void saveDraft(TagTreeVersionDO tagTreeVersion, TagTreeDTO tagTree) {
            // Service 单元测试只验证自动生成的回滚版本元数据。
        }
    }

}

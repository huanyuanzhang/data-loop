package com.deepway.adc.datamini.repository.tag;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.deepway.adc.datamini.dal.dataobject.tag.TagTreeVersionDO;
import com.deepway.adc.datamini.dal.mapper.tag.TagTreeVersionMapper;
import com.deepway.adc.datamini.enums.tag.TagTreeVersionActiveStatusEnum;
import com.deepway.adc.datamini.repository.query.tag.TagVersionPageQuery;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import com.deepway.adc.framework.mybatis.core.util.MyBatisUtils;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;

/**
 * 标签树版本 Repository，负责状态查询、上线版本切换和事务行锁。
 */
@Repository
public class TagTreeVersionRepository {

    @Resource
    private TagTreeVersionMapper tagTreeVersionMapper;

    /** 查询包含快照和差异大字段的完整版本，仅供编辑、审核和差异查询使用。 */
    public TagTreeVersionDO selectById(Long tagTreeVersionId) {
        return tagTreeVersionMapper.selectById(tagTreeVersionId);
    }

    /** 按全局唯一版本编码查询缓存定位字段，不读取版本 JSON 大字段。 */
    public TagTreeVersionDO selectMetadataByCode(String tagTreeVersionCode) {
        LambdaQueryWrapper<TagTreeVersionDO> tagTreeVersionQueryWrapper = new LambdaQueryWrapperX<TagTreeVersionDO>()
                .select(TagTreeVersionDO::getId, TagTreeVersionDO::getVersionCode,
                        TagTreeVersionDO::getStatus, TagTreeVersionDO::getIsActive,
                        TagTreeVersionDO::getUpdateTime)
                .eq(TagTreeVersionDO::getVersionCode, tagTreeVersionCode);
        return tagTreeVersionMapper.selectOne(tagTreeVersionQueryWrapper);
    }

    public TagTreeVersionDO selectByCode(String tagTreeVersionCode) {
        LambdaQueryWrapper<TagTreeVersionDO> tagTreeVersionQueryWrapper = new LambdaQueryWrapperX<TagTreeVersionDO>()
                .eq(TagTreeVersionDO::getVersionCode, tagTreeVersionCode);
        return tagTreeVersionMapper.selectOne(tagTreeVersionQueryWrapper);
    }

    /**
     * 查询所有版本编码，版本号生成器只读取轻量字段，不加载快照和差异 JSON。
     */
    public List<String> selectVersionCodes() {
        LambdaQueryWrapper<TagTreeVersionDO> tagTreeVersionQueryWrapper = new LambdaQueryWrapperX<TagTreeVersionDO>()
                .select(TagTreeVersionDO::getVersionCode);
        return tagTreeVersionMapper.selectList(tagTreeVersionQueryWrapper)
                .stream()
                .map(TagTreeVersionDO::getVersionCode)
                .filter(tagTreeVersionCode -> tagTreeVersionCode != null
                        && !tagTreeVersionCode.isBlank())
                .toList();
    }

    /**
     * 批量读取历史版本缓存定位字段，供打标结果按记录版本还原单位等展示属性。
     * 快照缓存未命中时由 TagDraftManager 按 ID 回源完整版本，
     * 避免分页请求重复传输 JSON 大字段。
     */
    public List<TagTreeVersionDO> selectMetadataByTagTreeVersionCodes(
            Collection<String> tagTreeVersionCodeCollection) {
        if (tagTreeVersionCodeCollection.isEmpty()) {
            return List.of();
        }
        LambdaQueryWrapper<TagTreeVersionDO> tagTreeVersionQueryWrapper = new LambdaQueryWrapperX<TagTreeVersionDO>()
                .select(TagTreeVersionDO::getId, TagTreeVersionDO::getVersionCode,
                        TagTreeVersionDO::getUpdateTime)
                .in(TagTreeVersionDO::getVersionCode, tagTreeVersionCodeCollection);
        return tagTreeVersionMapper.selectList(tagTreeVersionQueryWrapper);
    }

    /**
     * 分页查询版本展示字段，明确排除快照和差异 JSON，避免历史版本增长后产生大对象全量读取。
     */
    public PageResult<TagTreeVersionDO> selectPageMetadata(TagVersionPageQuery tagVersionPageQuery) {
        LambdaQueryWrapper<TagTreeVersionDO> tagTreeVersionQueryWrapper = tagVersionPageQuery.toWrapper();
        tagTreeVersionQueryWrapper.select(TagTreeVersionDO::getId, TagTreeVersionDO::getVersionCode,
                TagTreeVersionDO::getVersionName, TagTreeVersionDO::getStatus,
                TagTreeVersionDO::getRejectReason, TagTreeVersionDO::getReviewer,
                TagTreeVersionDO::getReviewTime, TagTreeVersionDO::getIsActive,
                TagTreeVersionDO::getDescription, TagTreeVersionDO::getPublishedTime,
                TagTreeVersionDO::getCreator, TagTreeVersionDO::getCreateTime,
                TagTreeVersionDO::getUpdater, TagTreeVersionDO::getUpdateTime);
        Page<TagTreeVersionDO> tagTreeVersionPage = MyBatisUtils.buildPage(tagVersionPageQuery);
        tagTreeVersionMapper.selectPage(tagTreeVersionPage, tagTreeVersionQueryWrapper);
        return new PageResult<>(tagTreeVersionPage.getRecords(), tagTreeVersionPage.getTotal());
    }

    /** 查询完整上线版本，供发布差异计算和新草稿基线复制使用。 */
    public List<TagTreeVersionDO> selectActive() {
        LambdaQueryWrapper<TagTreeVersionDO> tagTreeVersionQueryWrapper = new LambdaQueryWrapperX<TagTreeVersionDO>()
                .eq(TagTreeVersionDO::getIsActive, TagTreeVersionActiveStatusEnum.ACTIVE.getCode())
                .orderByDesc(TagTreeVersionDO::getId);
        return tagTreeVersionMapper.selectList(tagTreeVersionQueryWrapper);
    }

    /** 查询上线版本定位字段，供分层查询返回版本状态。 */
    public List<TagTreeVersionDO> selectActiveMetadata() {
        LambdaQueryWrapper<TagTreeVersionDO> tagTreeVersionQueryWrapper = new LambdaQueryWrapperX<TagTreeVersionDO>()
                .select(TagTreeVersionDO::getId, TagTreeVersionDO::getVersionCode,
                        TagTreeVersionDO::getStatus, TagTreeVersionDO::getIsActive,
                        TagTreeVersionDO::getUpdateTime)
                .eq(TagTreeVersionDO::getIsActive, TagTreeVersionActiveStatusEnum.ACTIVE.getCode())
                .orderByDesc(TagTreeVersionDO::getId);
        return tagTreeVersionMapper.selectList(tagTreeVersionQueryWrapper);
    }

    /** 按状态获取最近版本，主要用于选择草稿种子和校验是否已有可编辑版本。 */
    public TagTreeVersionDO selectLatestByStatuses(Collection<Integer> tagTreeVersionStatusCollection) {
        LambdaQueryWrapper<TagTreeVersionDO> tagTreeVersionQueryWrapper = new LambdaQueryWrapperX<TagTreeVersionDO>()
                .in(TagTreeVersionDO::getStatus, tagTreeVersionStatusCollection)
                .orderByDesc(TagTreeVersionDO::getId)
                .last("LIMIT 1");
        List<TagTreeVersionDO> tagTreeVersionList = tagTreeVersionMapper.selectList(tagTreeVersionQueryWrapper);
        return tagTreeVersionList.isEmpty() ? null : tagTreeVersionList.get(0);
    }

    /** 获取最近的非上线变更版本，排除正在申请下线的上线记录。 */
    public TagTreeVersionDO selectLatestInactiveByStatuses(
            Collection<Integer> tagTreeVersionStatusCollection) {
        LambdaQueryWrapper<TagTreeVersionDO> tagTreeVersionQueryWrapper = new LambdaQueryWrapperX<TagTreeVersionDO>()
                .eq(TagTreeVersionDO::getIsActive, TagTreeVersionActiveStatusEnum.INACTIVE.getCode())
                .in(TagTreeVersionDO::getStatus, tagTreeVersionStatusCollection)
                .orderByDesc(TagTreeVersionDO::getId)
                .last("LIMIT 1");
        List<TagTreeVersionDO> tagTreeVersionList = tagTreeVersionMapper.selectList(tagTreeVersionQueryWrapper);
        return tagTreeVersionList.isEmpty() ? null : tagTreeVersionList.get(0);
    }

    /** 与完整查询语义一致，但只返回缓存定位所需的版本元数据。 */
    public TagTreeVersionDO selectLatestInactiveMetadataByStatuses(
            Collection<Integer> tagTreeVersionStatusCollection) {
        LambdaQueryWrapper<TagTreeVersionDO> tagTreeVersionQueryWrapper = new LambdaQueryWrapperX<TagTreeVersionDO>()
                .select(TagTreeVersionDO::getId, TagTreeVersionDO::getVersionCode,
                        TagTreeVersionDO::getStatus, TagTreeVersionDO::getIsActive,
                        TagTreeVersionDO::getUpdateTime)
                .eq(TagTreeVersionDO::getIsActive, TagTreeVersionActiveStatusEnum.INACTIVE.getCode())
                .in(TagTreeVersionDO::getStatus, tagTreeVersionStatusCollection)
                .orderByDesc(TagTreeVersionDO::getId)
                .last("LIMIT 1");
        List<TagTreeVersionDO> tagTreeVersionList = tagTreeVersionMapper.selectList(tagTreeVersionQueryWrapper);
        return tagTreeVersionList.isEmpty() ? null : tagTreeVersionList.get(0);
    }

    /**
     * 锁定最近的可编辑版本，保证并发编辑请求不会基于同一旧快照分别覆盖。
     */
    public TagTreeVersionDO selectLatestByStatusesForUpdate(Collection<Integer> tagTreeVersionStatusCollection) {
        LambdaQueryWrapper<TagTreeVersionDO> tagTreeVersionQueryWrapper = new LambdaQueryWrapperX<TagTreeVersionDO>()
                .in(TagTreeVersionDO::getStatus, tagTreeVersionStatusCollection)
                .orderByDesc(TagTreeVersionDO::getId)
                .last("LIMIT 1 FOR UPDATE");
        List<TagTreeVersionDO> tagTreeVersionList = tagTreeVersionMapper.selectList(tagTreeVersionQueryWrapper);
        return tagTreeVersionList.isEmpty() ? null : tagTreeVersionList.get(0);
    }

    /**
     * 在当前事务内锁定版本状态，串行化标签树编辑和状态流转。
     */
    public void lockVersionState() {
        LambdaQueryWrapper<TagTreeVersionDO> tagTreeVersionQueryWrapper = new LambdaQueryWrapperX<TagTreeVersionDO>()
                .select(TagTreeVersionDO::getId)
                .orderByDesc(TagTreeVersionDO::getId)
                .last("LIMIT 1 FOR UPDATE");
        tagTreeVersionMapper.selectList(tagTreeVersionQueryWrapper);
    }

    /** 统计指定状态版本，用于实现全局待审核写锁。 */
    public long countByStatus(Integer tagTreeVersionStatus) {
        LambdaQueryWrapper<TagTreeVersionDO> tagTreeVersionQueryWrapper = new LambdaQueryWrapperX<TagTreeVersionDO>()
                .eq(TagTreeVersionDO::getStatus, tagTreeVersionStatus);
        return tagTreeVersionMapper.selectCount(tagTreeVersionQueryWrapper);
    }

    public void insert(TagTreeVersionDO tagTreeVersion) {
        tagTreeVersionMapper.insert(tagTreeVersion);
    }

    public void update(TagTreeVersionDO tagTreeVersion) {
        tagTreeVersionMapper.updateById(tagTreeVersion);
    }

    /**
     * 发布新版本时原子下线其他上线记录，维护只允许一个 is_active=1 的业务约束。
     */
    public void deactivateOtherVersions(Long currentTagTreeVersionId, Integer deprecatedTagTreeVersionStatus,
                                        String tagTreeVersionUpdater) {
        LambdaUpdateWrapper<TagTreeVersionDO> tagTreeVersionUpdateWrapper = new LambdaUpdateWrapper<TagTreeVersionDO>()
                .eq(TagTreeVersionDO::getIsActive, TagTreeVersionActiveStatusEnum.ACTIVE.getCode())
                .ne(TagTreeVersionDO::getId, currentTagTreeVersionId)
                .set(TagTreeVersionDO::getIsActive, TagTreeVersionActiveStatusEnum.INACTIVE.getCode())
                .set(TagTreeVersionDO::getStatus, deprecatedTagTreeVersionStatus)
                .set(TagTreeVersionDO::getUpdater, tagTreeVersionUpdater)
                .set(TagTreeVersionDO::getUpdateTime, LocalDateTime.now());
        tagTreeVersionMapper.update(null, tagTreeVersionUpdateWrapper);
    }
}

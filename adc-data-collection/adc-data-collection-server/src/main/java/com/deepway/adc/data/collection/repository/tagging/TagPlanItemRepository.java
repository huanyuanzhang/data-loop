package com.deepway.adc.data.collection.repository.tagging;

import com.deepway.adc.data.collection.dal.dataobject.tagging.TagPlanItemDO;
import com.deepway.adc.data.collection.dal.mapper.tagging.TagPlanItemMapper;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Repository;

import java.util.List;

/**
 * 计划标签明细 Repository，含复活式写入。
 */
@Repository
@Slf4j
public class TagPlanItemRepository {

    @Resource
    private TagPlanItemMapper tagPlanItemMapper;

    public void insert(TagPlanItemDO item) {
        tagPlanItemMapper.insert(item);
    }

    /** 查同键行（含软删），供复活策略判断复用 / 复活 / 新插。 */
    public TagPlanItemDO selectByUniqueKeyIncludeDeleted(Long planId, String tagCode, String tagValue) {
        return tagPlanItemMapper.selectByUniqueKeyIncludeDeleted(planId, tagCode, tagValue);
    }

    /** 复活一条软删明细并刷新快照。 */
    public int reviveById(TagPlanItemDO item) {
        return tagPlanItemMapper.reviveById(item);
    }

    /** 按计划查全部有效明细，面板按 sort_order、id 升序。 */
    public List<TagPlanItemDO> selectListByPlanId(Long planId) {
        LambdaQueryWrapperX<TagPlanItemDO> wrapper = new LambdaQueryWrapperX<>();
        wrapper.eq(TagPlanItemDO::getPlanId, planId);
        wrapper.orderByAsc(TagPlanItemDO::getSortOrder);
        wrapper.orderByAsc(TagPlanItemDO::getId);
        return tagPlanItemMapper.selectList(wrapper);
    }

    /**
     * 按多个计划ID批量查全部有效明细，用于跨计划合并面板。
     *
     * <p>排序：sort_order ASC、plan_id ASC、id ASC，配合 Service 层按 (tagCode, tagValue)
     * putIfAbsent 实现首条保留的去重策略。</p>
     *
     * @param planIds 计划ID列表，为空时返回空列表
     * @return 明细列表
     */
    public List<TagPlanItemDO> selectListByPlanIds(List<Long> planIds) {
        if (planIds == null || planIds.isEmpty()) {
            return List.of();
        }
        LambdaQueryWrapperX<TagPlanItemDO> wrapper = new LambdaQueryWrapperX<>();
        wrapper.in(TagPlanItemDO::getPlanId, planIds);
        wrapper.orderByAsc(TagPlanItemDO::getSortOrder);
        wrapper.orderByAsc(TagPlanItemDO::getPlanId);
        wrapper.orderByAsc(TagPlanItemDO::getId);
        return tagPlanItemMapper.selectList(wrapper);
    }

    public TagPlanItemDO selectById(Long id) {
        return tagPlanItemMapper.selectById(id);
    }

    /** 软删某计划下全部明细（重置圈选时用）。 */
    public int deleteByPlanId(Long planId) {
        LambdaQueryWrapperX<TagPlanItemDO> wrapper = new LambdaQueryWrapperX<>();
        wrapper.eq(TagPlanItemDO::getPlanId, planId);
        return tagPlanItemMapper.delete(wrapper);
    }
}

package com.deepway.adc.data.collection.repository.tagging;

import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagRecordDO;
import com.deepway.adc.data.collection.dal.mapper.tagging.TagRecordMapper;
import com.deepway.adc.data.collection.enums.tagging.TagRecordStatusEnum;
import com.deepway.adc.data.collection.repository.query.tagging.TagRecordQuery;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import com.deepway.adc.framework.mybatis.core.util.MyBatisUtils;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;

/**
 * 打标时段记录 Repository（核心事实表）。
 */
@Repository
@Slf4j
public class TagRecordRepository {

    @Resource
    private TagRecordMapper tagRecordMapper;

    public void insert(TagRecordDO record) {
        tagRecordMapper.insert(record);
    }

    public TagRecordDO selectById(Long id) {
        return tagRecordMapper.selectById(id);
    }

    /**
     * 逻辑删除单条记录，返回实际改动行数。
     * 传实体而不是 id，MyBatis-Plus 才会把带 update fill 的列一并写进 SET；
     * 外网打标台没有平台登录态，审计填充取不到用户，updater 显式传打标人。
     */
    public int deleteById(Long id, String updater) {
        TagRecordDO record = new TagRecordDO();
        record.setId(id);
        record.setUpdater(updater);
        return tagRecordMapper.deleteById(record);
    }

    /** CLIP 匹配候选粗筛，见技术方案 3.2；精确交集由匹配引擎计算。 */
    public List<TagRecordDO> selectMatchCandidates(String vehicleNo, Long clipStart, Long clipEnd) {
        return tagRecordMapper.selectMatchCandidates(vehicleNo, clipStart, clipEnd);
    }

    /** 记录批量改状态，返回实际改动行数。 */
    public int batchUpdateStatus(Collection<Long> ids, Integer targetStatus, Collection<Integer> allowedFromStatuses, String updater) {
        return tagRecordMapper.batchUpdateStatus(ids, targetStatus, allowedFromStatuses, updater);
    }

    /** 查某作业下的全部记录，打标台记录列表与提交校验用，按 id 倒序。 */
    public List<TagRecordDO> selectListByTaskId(Long taskId) {
        LambdaQueryWrapperX<TagRecordDO> wrapper = new LambdaQueryWrapperX<>();
        wrapper.eq(TagRecordDO::getTaskId, taskId);
        wrapper.orderByDesc(TagRecordDO::getId);
        return tagRecordMapper.selectList(wrapper);
    }

    /** 统计某作业下处于指定状态集合的记录数，用于回填 record_count。 */
    public long countByTaskIdAndStatuses(Long taskId, Collection<Integer> statuses) {
        LambdaQueryWrapperX<TagRecordDO> wrapper = new LambdaQueryWrapperX<>();
        wrapper.eq(TagRecordDO::getTaskId, taskId);
        wrapper.in(TagRecordDO::getRecordStatus, statuses);
        return tagRecordMapper.selectCount(wrapper);
    }

    /**
     * 批量补录去重：相同作业下查完全相同的有效记录（task_id + tag_code + tag_value + start_time + end_time），
     * 已存在则跳过。只在串行化保护内调用，不依赖数据库唯一键。
     */
    public boolean existsIdenticalActive(Long taskId, String tagCode, String tagValue, Long startTime, Long endTime) {
        LambdaQueryWrapperX<TagRecordDO> wrapper = new LambdaQueryWrapperX<>();
        wrapper.eq(TagRecordDO::getTaskId, taskId);
        wrapper.eq(TagRecordDO::getTagCode, tagCode);
        wrapper.eq(TagRecordDO::getTagValue, tagValue);
        wrapper.eq(TagRecordDO::getStartTime, startTime);
        wrapper.eq(TagRecordDO::getEndTime, endTime);
        wrapper.in(TagRecordDO::getRecordStatus, List.of(TagRecordStatusEnum.PENDING.getCode(), TagRecordStatusEnum.CONFIRMED.getCode()));
        wrapper.last("LIMIT 1");
        return tagRecordMapper.selectCount(wrapper) > 0;
    }

    public PageResult<TagRecordDO> selectPage(TagRecordQuery query) {
        Page<TagRecordDO> page = MyBatisUtils.buildPage(query);
        tagRecordMapper.selectPage(page, query.toWrapper());
        return new PageResult<>(page.getRecords(), page.getTotal());
    }
}

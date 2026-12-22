package com.deepway.adc.data.collection.repository.tagging;

import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagTaskDO;
import com.deepway.adc.data.collection.dal.mapper.tagging.TagTaskMapper;
import com.deepway.adc.data.collection.enums.tagging.TagTaskStatusEnum;
import com.deepway.adc.data.collection.repository.query.tagging.TagTaskQuery;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import com.deepway.adc.framework.mybatis.core.util.MyBatisUtils;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Repository;

import java.time.LocalDate;

/**
 * 打标作业 Repository。
 */
@Repository
@Slf4j
public class TagTaskRepository {

    @Resource
    private TagTaskMapper tagTaskMapper;

    public void insert(TagTaskDO task) {
        tagTaskMapper.insert(task);
    }

    public TagTaskDO selectById(Long id) {
        return tagTaskMapper.selectById(id);
    }

    public void update(TagTaskDO task) {
        tagTaskMapper.updateById(task);
    }

    /**
     * 查同计划 + 同车 + 同业务日期的进行中作业，用于「同车同日只保留一个进行中作业」的复用 / 互斥判定。
     */
    public TagTaskDO selectRunningByPlanVehicleDate(Long planId, String vehicleNo, LocalDate bizDate) {
        LambdaQueryWrapperX<TagTaskDO> wrapper = new LambdaQueryWrapperX<>();
        wrapper.eq(TagTaskDO::getPlanId, planId);
        wrapper.eq(TagTaskDO::getVehicleNo, vehicleNo);
        wrapper.eq(TagTaskDO::getBizDate, bizDate);
        wrapper.eq(TagTaskDO::getTaskStatus, TagTaskStatusEnum.RUNNING.getCode());
        wrapper.orderByDesc(TagTaskDO::getId);
        wrapper.last("LIMIT 1");
        return tagTaskMapper.selectOne(wrapper);
    }

    public int updateRecordCount(Long taskId, int delta, String updater) {
        return tagTaskMapper.updateRecordCount(taskId, delta, updater);
    }

    public int expandRecordTimeBounds(Long taskId, Long startTime, Long endTime, String updater) {
        return tagTaskMapper.expandRecordTimeBounds(taskId, startTime, endTime, updater);
    }

    public PageResult<TagTaskDO> selectPage(TagTaskQuery query) {
        Page<TagTaskDO> page = MyBatisUtils.buildPage(query);
        tagTaskMapper.selectPage(page, query.toWrapper());
        return new PageResult<>(page.getRecords(), page.getTotal());
    }
}

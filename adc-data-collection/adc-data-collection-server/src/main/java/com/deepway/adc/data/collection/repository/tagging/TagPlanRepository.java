package com.deepway.adc.data.collection.repository.tagging;

import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagPlanDO;
import com.deepway.adc.data.collection.dal.mapper.tagging.TagPlanMapper;
import com.deepway.adc.data.collection.repository.query.tagging.TagPlanQuery;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import com.deepway.adc.framework.mybatis.core.util.MyBatisUtils;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Repository;

import java.time.LocalDate;
import java.util.List;

/**
 * 打标计划 Repository，负责持久化与分页条件组装。
 */
@Repository
@Slf4j
public class TagPlanRepository {

    @Resource
    private TagPlanMapper tagPlanMapper;

    public void insert(TagPlanDO plan) {
        tagPlanMapper.insert(plan);
    }

    public TagPlanDO selectById(Long id) {
        return tagPlanMapper.selectById(id);
    }

    /** 按计划号（共享链接令牌）查询有效计划。 */
    public TagPlanDO selectByPlanNo(String planNo) {
        LambdaQueryWrapperX<TagPlanDO> wrapper = new LambdaQueryWrapperX<>();
        wrapper.eq(TagPlanDO::getPlanNo, planNo);
        return tagPlanMapper.selectOne(wrapper);
    }

    public void update(TagPlanDO plan) {
        tagPlanMapper.updateById(plan);
    }

    /** 原子增减明细冗余计数。 */
    public int updateItemCount(Long planId, int delta) {
        return tagPlanMapper.updateItemCount(planId, delta);
    }

    /** 批量关闭 dateTo 早于 today 的进行中计划，返回关闭条数。 */
    public int closeExpiredPlans(LocalDate today) {
        return tagPlanMapper.closeExpiredPlans(today);
    }

    /**
     * 按车辆 + 业务日期查询进行中的打标计划（跨计划合并面板用）。
     *
     * @param vehicleNo 车辆编号
     * @param bizDate   业务日期
     * @return 进行中计划列表，按 id 升序
     */
    public List<TagPlanDO> selectListByVehicleAndDate(String vehicleNo, LocalDate bizDate) {
        return tagPlanMapper.selectListByVehicleAndDate(vehicleNo, bizDate);
    }

    public PageResult<TagPlanDO> selectPage(TagPlanQuery query) {
        Page<TagPlanDO> page = MyBatisUtils.buildPage(query);
        tagPlanMapper.selectPage(page, query.toWrapper());
        return new PageResult<>(page.getRecords(), page.getTotal());
    }
}

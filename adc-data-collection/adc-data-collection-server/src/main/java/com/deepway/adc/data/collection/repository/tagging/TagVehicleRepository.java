package com.deepway.adc.data.collection.repository.tagging;

import com.deepway.adc.data.collection.dal.dataobject.tagging.TagVehicleDO;
import com.deepway.adc.data.collection.dal.mapper.tagging.TagVehicleMapper;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Repository;

import java.util.List;

/**
 * 车辆候选 Repository。
 */
@Repository
@Slf4j
public class TagVehicleRepository {

    @Resource
    private TagVehicleMapper tagVehicleMapper;

    public TagVehicleDO selectByVehicleNo(String vehicleNo) {
        LambdaQueryWrapperX<TagVehicleDO> wrapper = new LambdaQueryWrapperX<>();
        wrapper.eq(TagVehicleDO::getVehicleNo, vehicleNo);
        return tagVehicleMapper.selectOne(wrapper);
    }

    public void insert(TagVehicleDO vehicle) {
        tagVehicleMapper.insert(vehicle);
    }

    /** 创建计划时车辆选择器的下拉候选，按创建时间倒序。 */
    public List<TagVehicleDO> selectAllCandidates() {
        LambdaQueryWrapperX<TagVehicleDO> wrapper = new LambdaQueryWrapperX<>();
        wrapper.orderByDesc(TagVehicleDO::getCreateTime);
        return tagVehicleMapper.selectList(wrapper);
    }
}

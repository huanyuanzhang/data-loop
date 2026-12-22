package com.deepway.adc.data.collection.dal.mapper.tagging;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagVehicleDO;
import org.apache.ibatis.annotations.Mapper;

/**
 * 车辆候选 Mapper。
 */
@Mapper
public interface TagVehicleMapper extends BaseMapper<TagVehicleDO> {
}

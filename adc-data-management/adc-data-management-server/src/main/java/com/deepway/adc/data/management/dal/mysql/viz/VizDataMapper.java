package com.deepway.adc.data.management.dal.mysql.viz;

import com.deepway.adc.data.management.dal.dataobject.viz.VizDataDO;
import com.deepway.adc.framework.mybatis.core.mapper.BaseMapperX;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import org.apache.ibatis.annotations.Mapper;

import java.util.List;

/**
 * 可视化数据 Mapper
 */
@Mapper
public interface VizDataMapper extends BaseMapperX<VizDataDO> {


    default VizDataDO selectBySourceIdAndType(String sourceId, String type) {
        return selectOne(new LambdaQueryWrapperX<VizDataDO>()
                .eq(VizDataDO::getSourceId, sourceId)
                .eq(VizDataDO::getType, type));
    }

    default List<VizDataDO> selectBySourceIds(List<String> sourceIds) {
        return selectList(new LambdaQueryWrapperX<VizDataDO>()
                .in(VizDataDO::getSourceId, sourceIds)
                .orderByDesc(VizDataDO::getId));
    }

}

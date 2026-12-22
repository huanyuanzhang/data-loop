package com.deepway.adc.data.management.dal.mysql.dataset;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetLineageDO;
import com.deepway.adc.framework.mybatis.core.mapper.BaseMapperX;
import org.apache.ibatis.annotations.Mapper;

import java.util.List;

/**
 * 数据集血缘关系 Mapper
 */
@Mapper
public interface DatasetLineageMapper extends BaseMapperX<DatasetLineageDO> {

    default DatasetLineageDO selectByFromAndTo(Long fromVersionId, Long toVersionId, String relationType) {
        return selectOne(new LambdaQueryWrapper<DatasetLineageDO>()
                .eq(DatasetLineageDO::getFromVersionId, fromVersionId)
                .eq(DatasetLineageDO::getToVersionId, toVersionId)
                .eq(relationType != null, DatasetLineageDO::getRelationType, relationType));
    }

    default List<DatasetLineageDO> selectListByToVersionId(Long toVersionId) {
        return selectList(new LambdaQueryWrapper<DatasetLineageDO>()
                .eq(DatasetLineageDO::getToVersionId, toVersionId)
                .orderByDesc(DatasetLineageDO::getId));
    }

}

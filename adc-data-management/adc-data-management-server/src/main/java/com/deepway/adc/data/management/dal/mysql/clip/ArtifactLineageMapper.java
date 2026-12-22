package com.deepway.adc.data.management.dal.mysql.clip;

import com.deepway.adc.data.management.dal.dataobject.clip.ArtifactLineageDO;
import com.deepway.adc.framework.mybatis.core.mapper.BaseMapperX;
import org.apache.ibatis.annotations.Mapper;

/**
 * 产物血缘关系 Mapper
 */
@Mapper
public interface ArtifactLineageMapper extends BaseMapperX<ArtifactLineageDO> {
}

package com.deepway.adc.datamini.dal.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.deepway.adc.datamini.dal.dataobject.ArtifactDO;
import com.deepway.adc.datamini.enums.ArtifactStatusEnum;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import org.apache.ibatis.annotations.Mapper;
import org.springframework.util.CollectionUtils;

import java.util.Collection;
import java.util.Collections;
import java.util.List;

/**
 * 产物 Mapper（PostgreSQL dm_artifact）。
 */
@Mapper
public interface ArtifactMapper extends BaseMapper<ArtifactDO> {

    /** 按 clip 主键集合 + 产物类型查询可用（拷贝完成）产物，入参为空时直接返回空列表。 */
    default List<ArtifactDO> selectAvailableByClipIdsAndType(Collection<Long> clipIds, String artifactType) {
        if (CollectionUtils.isEmpty(clipIds)) {
            return Collections.emptyList();
        }
        return selectList(new LambdaQueryWrapperX<ArtifactDO>()
                .in(ArtifactDO::getClipId, clipIds)
                .eq(ArtifactDO::getArtifactType, artifactType)
                .eq(ArtifactDO::getStatus, ArtifactStatusEnum.AVAILABLE.getStatus()));
    }
}

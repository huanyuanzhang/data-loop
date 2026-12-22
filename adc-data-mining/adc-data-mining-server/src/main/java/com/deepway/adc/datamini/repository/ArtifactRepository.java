package com.deepway.adc.datamini.repository;

import com.deepway.adc.datamini.dal.dataobject.ArtifactDO;
import com.deepway.adc.datamini.dal.mapper.ArtifactMapper;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;

/**
 * 产物 Repository（PostgreSQL dm_artifact）。
 * <p>
 * 服务于 Clip 详情 GT 产物地址回填；⚠️ 只读，写入由数据接入链路负责。
 */
@Repository
public class ArtifactRepository {

    @Resource
    private ArtifactMapper artifactMapper;

    /** 按 clip 主键集合 + 产物类型查询可用（拷贝完成）产物。 */
    public List<ArtifactDO> selectAvailableByClipIdsAndType(Collection<Long> clipIds, String artifactType) {
        return artifactMapper.selectAvailableByClipIdsAndType(clipIds, artifactType);
    }
}

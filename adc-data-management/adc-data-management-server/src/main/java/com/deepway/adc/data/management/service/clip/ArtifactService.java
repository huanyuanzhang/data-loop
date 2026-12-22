package com.deepway.adc.data.management.service.clip;

import com.deepway.adc.data.management.dal.dataobject.clip.ArtifactDO;

/**
 * 产物 Service
 */
public interface ArtifactService {

    /**
     * 根据Clip ID和产物类型查询
     */
    ArtifactDO getByClipIdAndType(Long clipId, String artifactType);

    /**
     * 查询状态为AVAILABLE的产物（按clipId + type + name）
     */
    ArtifactDO getAvailableByClipIdAndTypeName(Long clipId, String artifactType, String artifactName);

    /**
     * 插入Artifact记录
     */
    int createArtifact(ArtifactDO artifactDO);

    /**
     * 根据ID更新Artifact
     */
    int updateArtifactById(ArtifactDO artifactDO);

    /**
     * 按ID条件更新，仅当当前 checksum 与期望值一致时生效（并发防重触发）
     *
     * @return 更新行数，0 表示 checksum 已被并发覆盖
     */
    int updateArtifactByIdAndOldChecksum(ArtifactDO artifactDO, String expectedChecksum);

    /**
     * 原子化处理新产物：废弃旧产物 + 插入新产物 + 插入血缘关系
     *
     * @param newArtifact       新产物（未入库）
     * @param rawSegmentArtifact raw_segment产物，可为null
     * @return 新产物ID
     */
    Long replaceArtifactWithLineage(ArtifactDO newArtifact, ArtifactDO rawSegmentArtifact);

}

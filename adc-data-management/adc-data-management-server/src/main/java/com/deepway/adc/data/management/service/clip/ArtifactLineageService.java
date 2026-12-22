package com.deepway.adc.data.management.service.clip;

import com.deepway.adc.data.management.dal.dataobject.clip.ArtifactLineageDO;

/**
 * 产物血缘关系 Service
 */
public interface ArtifactLineageService {

    /**
     * 插入血缘关系
     */
    int createLineage(ArtifactLineageDO lineageDO);

}

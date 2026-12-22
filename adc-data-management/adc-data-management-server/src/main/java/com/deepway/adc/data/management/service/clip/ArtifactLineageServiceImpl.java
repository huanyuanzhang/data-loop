package com.deepway.adc.data.management.service.clip;

import com.deepway.adc.data.management.dal.dataobject.clip.ArtifactLineageDO;
import com.deepway.adc.data.management.dal.mysql.clip.ArtifactLineageMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

/**
 * 产物血缘关系 Service 实现
 */
@Service
@Slf4j
@RequiredArgsConstructor
public class ArtifactLineageServiceImpl implements ArtifactLineageService {

    private final ArtifactLineageMapper artifactLineageMapper;

    @Override
    public int createLineage(ArtifactLineageDO lineageDO) {
        return artifactLineageMapper.insert(lineageDO);
    }

}

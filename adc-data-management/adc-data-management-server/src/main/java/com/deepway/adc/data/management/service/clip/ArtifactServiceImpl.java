package com.deepway.adc.data.management.service.clip;

import cn.hutool.core.util.ObjectUtil;
import com.deepway.adc.data.management.dal.dataobject.clip.ArtifactDO;
import com.deepway.adc.data.management.dal.dataobject.clip.ArtifactLineageDO;
import com.deepway.adc.data.management.dal.mysql.clip.ArtifactMapper;
import com.deepway.adc.data.management.enums.clip.ArtifactLineageRelationEnum;
import com.deepway.adc.data.management.enums.clip.ArtifactStatusEnum;
import com.deepway.adc.data.management.util.StoragePathUtil;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.apache.commons.lang.StringUtils;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;

/**
 * 产物 Service 实现
 */
@Service
@Slf4j
@RequiredArgsConstructor
public class ArtifactServiceImpl implements ArtifactService {

    private final ArtifactMapper artifactMapper;
    private final ArtifactLineageService artifactLineageService;

    @Override
    public ArtifactDO getByClipIdAndType(Long clipId, String artifactType) {
        return artifactMapper.selectByClipIdAndType(clipId, artifactType);
    }

    @Override
    public ArtifactDO getAvailableByClipIdAndTypeName(Long clipId, String artifactType, String artifactName) {
        return artifactMapper.selectAvailableByClipIdAndTypeName(clipId, artifactType, artifactName);
    }

    @Override
    public int createArtifact(ArtifactDO artifactDO) {
        return artifactMapper.insert(artifactDO);
    }

    @Override
    public int updateArtifactById(ArtifactDO artifactDO) {
        return artifactMapper.updateById(artifactDO);
    }

    @Override
    public int updateArtifactByIdAndOldChecksum(ArtifactDO artifactDO, String expectedChecksum) {
        return artifactMapper.updateByIdAndOldChecksum(artifactDO, expectedChecksum);
    }

    @Override
    @Transactional(rollbackFor = Exception.class)
    public Long replaceArtifactWithLineage(ArtifactDO newArtifact, ArtifactDO rawSegmentArtifact) {
        // 查询同clipId+type+name下状态为AVAILABLE的旧产物，存在则标记为DEPRECATED
        ArtifactDO oldArtifact = artifactMapper.selectAvailableByClipIdAndTypeName(
                newArtifact.getClipId(), newArtifact.getArtifactType(), newArtifact.getArtifactName());
        //判断版本是否变更  若无变更则不进行更新
        if (ObjectUtil.isNotEmpty(oldArtifact) && StringUtils.isNotEmpty(newArtifact.getProducerVersion())
                && newArtifact.getProducerVersion().equals(oldArtifact.getProducerVersion())) {
            return null;
        }
        //判断路径是否有变更  无变更则不记录版本变化（调用方路径先按入库口径规范化再比对）
        if (ObjectUtil.isNotEmpty(oldArtifact) && StringUtils.isNotEmpty(newArtifact.getStorageUri())
                && StoragePathUtil.normalize(newArtifact.getStorageUri()).equals(oldArtifact.getStorageUri())) {
            return null;
        }

        if (oldArtifact != null) {
            oldArtifact.setStatus(ArtifactStatusEnum.EXPIRED.getStatus());
            artifactMapper.updateById(oldArtifact);
            log.info("replaceArtifactWithLineage,旧Artifact标记为DEPRECATED,clipId:{}, type:{}, name:{}, id:{}",
                    newArtifact.getClipId(), newArtifact.getArtifactType(), newArtifact.getArtifactName(),
                    oldArtifact.getId());
        }

        // 插入新产物
        artifactMapper.insert(newArtifact);
        log.info("replaceArtifactWithLineage,插入Artifact,clipId:{}, type:{}, name:{}, path:{}, id:{}",
                newArtifact.getClipId(), newArtifact.getArtifactType(), newArtifact.getArtifactName(),
                newArtifact.getStorageUri(), newArtifact.getId());

        // 插入血缘关系：标准化产物来源于raw_segment
        if (rawSegmentArtifact != null) {
            ArtifactLineageDO lineageDO = new ArtifactLineageDO();
            lineageDO.setFromArtifactId(rawSegmentArtifact.getId());
            lineageDO.setToArtifactId(newArtifact.getId());
            lineageDO.setRelationType(ArtifactLineageRelationEnum.DERIVED_FROM.getRelation());
            lineageDO.setCreateTime(LocalDateTime.now());
            artifactLineageService.createLineage(lineageDO);
            log.info("replaceArtifactWithLineage,插入血缘关系,fromArtifactId:{}, toArtifactId:{}",
                    rawSegmentArtifact.getId(), newArtifact.getId());
        }

        // 插入版本血缘关系：旧产物派生出新版本
        if (oldArtifact != null) {
            ArtifactLineageDO versionLineage = new ArtifactLineageDO();
            versionLineage.setFromArtifactId(oldArtifact.getId());
            versionLineage.setToArtifactId(newArtifact.getId());
            versionLineage.setRelationType(ArtifactLineageRelationEnum.VERSION_OF.getRelation());
            versionLineage.setCreateTime(LocalDateTime.now());
            artifactLineageService.createLineage(versionLineage);
            log.info("replaceArtifactWithLineage,插入版本血缘关系,fromArtifactId:{}, toArtifactId:{}",
                    oldArtifact.getId(), newArtifact.getId());
        }

        return newArtifact.getId();
    }

}

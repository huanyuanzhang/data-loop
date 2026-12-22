package com.deepway.adc.data.management.dal.mysql.clip;

import cn.hutool.core.collection.CollectionUtil;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.deepway.adc.data.management.dal.dataobject.clip.ArtifactDO;
import com.deepway.adc.data.management.enums.clip.ArtifactStatusEnum;
import com.deepway.adc.framework.mybatis.core.mapper.BaseMapperX;
import com.deepway.adc.framework.mybatis.core.query.LambdaQueryWrapperX;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.Collection;
import java.util.Collections;
import java.util.List;

/**
 * 产物 Mapper
 */
@Mapper
public interface ArtifactMapper extends BaseMapperX<ArtifactDO> {

    /**
     * 单条 SQL 聚合版本总帧数：dm_dataset_item(item_ref_id) JOIN dm_artifact(clip_id)，
     * DB 侧 JSONB 取 frame_count 求和，替代应用层分批遍历（原实现每 500 条 2 次往返 + 全量 metadata 传输）
     */
    @Select("SELECT COALESCE(SUM((a.metadata ->> 'frame_count')::bigint), 0) " +
            "FROM dm_artifact a " +
            "JOIN dm_dataset_item i ON i.item_ref_id = a.clip_id AND i.deleted = 0 " +
            "WHERE i.version_id = #{versionId} " +
            "AND a.artifact_type = 'aligned.index' " +
            "AND a.artifact_name = 'annotation_10hz' " +
            "AND a.status = 'AVAILABLE'")
    Long sumFrameCountByVersionId(@Param("versionId") Long versionId);

    default ArtifactDO selectByClipIdAndType(Long clipId, String artifactType) {
        return selectOne(new LambdaQueryWrapperX<ArtifactDO>()
                .eq(ArtifactDO::getClipId, clipId)
                .eq(ArtifactDO::getArtifactType, artifactType)
                .eq(ArtifactDO::getStatus, ArtifactStatusEnum.AVAILABLE));
    }

    /**
     * 按 ID 条件更新，仅当当前 checksum 与期望值一致时生效。
     * 用于并发回调防重：更新行数为 0 说明 checksum 已被其他线程覆盖，本线程放弃重触发标准化。
     * expectedChecksum 为 null 时不校验 checksum（SQL 无法等值匹配 NULL）。
     */
    default int updateByIdAndOldChecksum(ArtifactDO update, String expectedChecksum) {
        return update(update, new LambdaUpdateWrapper<ArtifactDO>()
                .eq(ArtifactDO::getId, update.getId())
                .eq(expectedChecksum != null, ArtifactDO::getChecksum, expectedChecksum));
    }

    default ArtifactDO selectAvailableByClipIdAndTypeName(Long clipId, String artifactType, String artifactName) {
        return selectOne(new LambdaQueryWrapperX<ArtifactDO>()
                .eq(ArtifactDO::getClipId, clipId)
                .eq(ArtifactDO::getArtifactType, artifactType)
                .eq(ArtifactDO::getArtifactName, artifactName)
                .eq(ArtifactDO::getStatus, ArtifactStatusEnum.AVAILABLE.getStatus()));
    }

    default List<ArtifactDO> selectAvailableByClipIds(Collection<Long> clipIds) {
        if (CollectionUtil.isEmpty(clipIds)) {
            return Collections.emptyList();
        }
        return selectList(new LambdaQueryWrapperX<ArtifactDO>()
                .in(ArtifactDO::getClipId, clipIds)
                .eq(ArtifactDO::getStatus, ArtifactStatusEnum.AVAILABLE.getStatus()));
    }

    default List<ArtifactDO> selectAvailableByClipId(Long clipId) {
        return selectList(new LambdaQueryWrapperX<ArtifactDO>()
                .eq(ArtifactDO::getClipId, clipId)
                .eq(ArtifactDO::getStatus, ArtifactStatusEnum.AVAILABLE.getStatus())
                .orderByAsc(ArtifactDO::getArtifactType)
                .orderByAsc(ArtifactDO::getId));
    }

    /**
     * 按 clipId 集合 + artifactType 查询可用产物（供冻结版本时分批聚合 raw_segment 大小）
     */
    /**
     * 按 clipId 集合 + artifactType 集合查询可用产物（供导出清单只取 raw_segment/gt 两类，减少无关产物内存占用）
     */
    default List<ArtifactDO> selectAvailableByClipIdsAndTypes(Collection<Long> clipIds, Collection<String> artifactTypes) {
        if (CollectionUtil.isEmpty(clipIds) || CollectionUtil.isEmpty(artifactTypes)) {
            return Collections.emptyList();
        }
        return selectList(new LambdaQueryWrapperX<ArtifactDO>()
                .in(ArtifactDO::getClipId, clipIds)
                .in(ArtifactDO::getArtifactType, artifactTypes)
                .eq(ArtifactDO::getStatus, ArtifactStatusEnum.AVAILABLE.getStatus()));
    }

    default List<ArtifactDO> selectAvailableByClipIdsAndType(Collection<Long> clipIds, String artifactType) {
        if (CollectionUtil.isEmpty(clipIds)) {
            return Collections.emptyList();
        }
        return selectList(new LambdaQueryWrapperX<ArtifactDO>()
                .in(ArtifactDO::getClipId, clipIds)
                .eq(ArtifactDO::getArtifactType, artifactType)
                .eq(ArtifactDO::getStatus, ArtifactStatusEnum.AVAILABLE.getStatus()));
    }

    /**
     * 按 clipId 集合 + artifactType + artifactName 查询可用产物
     */
    default List<ArtifactDO> selectAvailableByClipIdsAndTypeName(Collection<Long> clipIds,
                                                                  String artifactType,
                                                                  String artifactName) {
        if (CollectionUtil.isEmpty(clipIds)) {
            return Collections.emptyList();
        }
        return selectList(new LambdaQueryWrapperX<ArtifactDO>()
                .in(ArtifactDO::getClipId, clipIds)
                .eq(ArtifactDO::getArtifactType, artifactType)
                .eq(ArtifactDO::getArtifactName, artifactName)
                .eq(ArtifactDO::getStatus, ArtifactStatusEnum.AVAILABLE.getStatus()));
    }

    /**
     * 按 ID 批量更新产物状态，仅当前状态为 AVAILABLE 时生效（撤销 GT 交付时防并发覆盖）。
     * updater 非空时一并记录操作人，便于审计撤销动作。
     */
    default int updateStatusByIds(Collection<Long> ids, String status, String updater) {
        if (CollectionUtil.isEmpty(ids)) {
            return 0;
        }
        ArtifactDO update = new ArtifactDO();
        update.setStatus(status);
        if (updater != null && !updater.isBlank()) {
            update.setUpdater(updater);
        }
        return update(update, new LambdaUpdateWrapper<ArtifactDO>()
                .in(ArtifactDO::getId, ids)
                .eq(ArtifactDO::getStatus, ArtifactStatusEnum.AVAILABLE.getStatus()));
    }

}

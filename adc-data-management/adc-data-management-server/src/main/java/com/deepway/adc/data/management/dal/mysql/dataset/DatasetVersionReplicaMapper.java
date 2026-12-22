package com.deepway.adc.data.management.dal.mysql.dataset;

import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetVersionReplicaDO;
import com.deepway.adc.framework.mybatis.core.mapper.BaseMapperX;
import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Update;
import org.apache.ibatis.annotations.Param;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 数据集版本跨云副本 Mapper
 */
@Mapper
public interface DatasetVersionReplicaMapper extends BaseMapperX<DatasetVersionReplicaDO> {

    default DatasetVersionReplicaDO selectByUniqueKey(Long tenantId, Long versionId, String targetRegion) {
        return selectOne(new LambdaQueryWrapper<DatasetVersionReplicaDO>()
                .eq(DatasetVersionReplicaDO::getTenantId, tenantId)
                .eq(DatasetVersionReplicaDO::getVersionId, versionId)
                .eq(DatasetVersionReplicaDO::getTargetRegion, targetRegion));
    }

    /**
     * 任务成功收敛时置可用；副本行不存在时调用方先 get-or-create
     */
    @Update("UPDATE dm_dataset_version_replica SET status = 'AVAILABLE', last_success_task_id = #{taskId}, " +
            "last_sync_time = #{syncTime}, update_time = NOW() " +
            "WHERE id = #{id} AND deleted = 0")
    int updateAvailable(@Param("id") Long id, @Param("taskId") Long taskId,
                        @Param("syncTime") LocalDateTime syncTime);

    /**
     * 环境配置变更导致快照不一致：副本置未就绪并清空成功指针
     */
    @Update("UPDATE dm_dataset_version_replica SET status = 'NOT_AVAILABLE', last_success_task_id = NULL, " +
            "last_sync_time = NULL, update_time = NOW() " +
            "WHERE id = #{id} AND deleted = 0")
    int resetToNotAvailable(@Param("id") Long id);

    /**
     * 副本矩阵：数据集下全部副本行
     */
    default List<DatasetVersionReplicaDO> selectListByDatasetId(Long datasetId) {
        return selectList(new LambdaQueryWrapper<DatasetVersionReplicaDO>()
                .eq(DatasetVersionReplicaDO::getDatasetId, datasetId)
                .orderByAsc(DatasetVersionReplicaDO::getVersionId));
    }
}

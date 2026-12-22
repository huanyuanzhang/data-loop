package com.deepway.adc.data.management.dal.mysql.dataset;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.deepway.adc.data.management.controller.admin.dataset.sync.vo.DatasetSyncTaskPageReqVO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetSyncTaskDO;
import com.deepway.adc.framework.mybatis.core.mapper.BaseMapperX;
import com.deepway.adc.framework.common.pojo.PageResult;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;
import org.apache.ibatis.annotations.Param;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;

/**
 * 数据集版本跨云同步任务 Mapper
 */
@Mapper
public interface DatasetSyncTaskMapper extends BaseMapperX<DatasetSyncTaskDO> {

    /**
     * 同租户+版本+目标的活动任务（SCANNING/COPYING）；并发兜底靠部分唯一索引 uk_sync_task_active
     */
    default DatasetSyncTaskDO selectActiveByUniqueKey(Long tenantId, Long versionId, String targetRegion) {
        return selectOne(new LambdaQueryWrapper<DatasetSyncTaskDO>()
                .eq(DatasetSyncTaskDO::getTenantId, tenantId)
                .eq(DatasetSyncTaskDO::getVersionId, versionId)
                .eq(DatasetSyncTaskDO::getTargetRegion, targetRegion)
                .in(DatasetSyncTaskDO::getStatus, List.of("SCANNING", "COPYING"))
                .last("LIMIT 1"));
    }

    /**
     * 同租户同目标的活动任务（目标忙判定，跨版本）
     */
    default List<DatasetSyncTaskDO> selectActiveByTarget(Long tenantId, String targetRegion) {
        return selectList(new LambdaQueryWrapper<DatasetSyncTaskDO>()
                .eq(DatasetSyncTaskDO::getTenantId, tenantId)
                .eq(DatasetSyncTaskDO::getTargetRegion, targetRegion)
                .in(DatasetSyncTaskDO::getStatus, List.of("SCANNING", "COPYING")));
    }

    default List<DatasetSyncTaskDO> selectActiveByDataset(Long tenantId, Long datasetId) {
        return selectList(new LambdaQueryWrapper<DatasetSyncTaskDO>()
                .eq(DatasetSyncTaskDO::getTenantId, tenantId)
                .eq(DatasetSyncTaskDO::getDatasetId, datasetId)
                .in(DatasetSyncTaskDO::getStatus, List.of("SCANNING", "COPYING")));
    }

    /**
     * 当日任务号最大序号（Redis 计数丢失时初始化用）；task_no 形如 SYNC-20261105-0001
     */
    @Select("SELECT COALESCE(MAX(CAST(SPLIT_PART(task_no, '-', 3) AS INTEGER)), 0) "
            + "FROM dm_dataset_sync_task WHERE task_no LIKE #{taskNoPrefix} AND deleted = 0")
    long selectMaxTaskNoSeq(@Param("taskNoPrefix") String taskNoPrefix);

    /**
     * 重试：同一任务行 attempt+1 原位重置；
     * SUCCEEDED 允许重试 = 标记丢失后的强制重同步（明细全保留，重跑全 SKIPPED 后收敛重写标记）
     */
    @Update("UPDATE dm_dataset_sync_task SET attempt = attempt + 1, status = 'SCANNING', " +
            "error_message = NULL, start_time = NOW(), finish_time = NULL, update_time = NOW() " +
            "WHERE id = #{id} AND deleted = 0 AND status IN ('FAILED','CANCELLED','SUCCEEDED')")
    int resetForRetry(@Param("id") Long id);

    /**
     * 同租户+版本+目标的最新任务（任意状态）；一版本+目标仅允许一条任务行（唯一索引兜底）
     */
    default DatasetSyncTaskDO selectLatestByUniqueKey(Long tenantId, Long versionId, String targetRegion) {
        return selectOne(new LambdaQueryWrapper<DatasetSyncTaskDO>()
                .eq(DatasetSyncTaskDO::getTenantId, tenantId)
                .eq(DatasetSyncTaskDO::getVersionId, versionId)
                .eq(DatasetSyncTaskDO::getTargetRegion, targetRegion)
                .orderByDesc(DatasetSyncTaskDO::getId)
                .last("LIMIT 1"));
    }

    /**
     * 状态推进（带前置状态条件，防并发回退）
     */
    @Update("UPDATE dm_dataset_sync_task SET status = #{to}, update_time = NOW(), " +
            "error_message = #{errorMessage}, " +
            "finish_time = CASE WHEN #{to} IN ('SUCCEEDED','FAILED','CANCELLED') THEN NOW() ELSE finish_time END " +
            "WHERE id = #{id} AND deleted = 0 AND status = #{from}")
    int updateStatusGuarded(@Param("id") Long id, @Param("from") String from,
                            @Param("to") String to, @Param("errorMessage") String errorMessage);

    /**
     * 活动态（SCANNING/COPYING）直接置 FAILED（异步明细落库失败等内部异常收敛用，不要求精确前置状态）
     */
    @Update("UPDATE dm_dataset_sync_task SET status = 'FAILED', error_message = #{errorMessage}, " +
            "finish_time = NOW(), update_time = NOW() " +
            "WHERE id = #{id} AND deleted = 0 AND status IN ('SCANNING','COPYING')")
    int failIfActive(@Param("id") Long id, @Param("errorMessage") String errorMessage);

    /**
     * 记录流水线实例编码（提交成功后）；不改状态，COPYING 由首个带 clip 的回调驱动
     */
    @Update("UPDATE dm_dataset_sync_task SET pipeline_instance_code = #{instanceCode}, " +
            "update_time = NOW() " +
            "WHERE id = #{id} AND deleted = 0")
    int updateInstanceCode(@Param("id") Long id, @Param("instanceCode") String instanceCode);

    /**
     * 进入 Clip 复制阶段：SCANNING → COPYING（首个带 clip 的回调触发；守卫防重复/回退）
     */
    @Update("UPDATE dm_dataset_sync_task SET status = 'COPYING', update_time = NOW() " +
            "WHERE id = #{id} AND deleted = 0 AND status = 'SCANNING'")
    int markCopying(@Param("id") Long id);

    /**
     * 悲观锁任务行（FOR UPDATE）：并发终态回调下串行化「聚合明细 → 回写计数」，防止丢失更新。
     * 必须在事务内调用，锁持有到事务结束；无匹配行返回 null。
     */
    @Select("SELECT id FROM dm_dataset_sync_task WHERE id = #{id} AND deleted = 0 FOR UPDATE")
    Long lockByIdForUpdate(@Param("id") Long id);

    /**
     * 四计数回写（明细聚合后统一刷入）。
     * total_clip_count 是创建时冻结的版本 Clip 总数，用于「明细补插完整」守卫与标记 clipCount，
     * 不能在此被聚合值覆盖，否则守卫恒成立、明细未插完即会提前收敛。
     */
    @Update("UPDATE dm_dataset_sync_task SET skipped_count = #{skipped}, " +
            "pending_count = #{pending}, succeeded_count = #{succeeded}, failed_count = #{failed}, " +
            "cancelled_count = #{cancelled}, update_time = NOW() " +
            "WHERE id = #{id} AND deleted = 0")
    int updateCounts(@Param("id") Long id, @Param("skipped") Long skipped,
                     @Param("pending") Long pending, @Param("succeeded") Long succeeded,
                     @Param("failed") Long failed, @Param("cancelled") Long cancelled);

    /**
     * 兜底扫描：同步中超时未活动的任务
     */
    default List<DatasetSyncTaskDO> selectSyncingStaleTasks(LocalDateTime olderThan, int limit) {
        return selectList(new LambdaQueryWrapper<DatasetSyncTaskDO>()
                .in(DatasetSyncTaskDO::getStatus, List.of("SCANNING", "COPYING"))
                .lt(DatasetSyncTaskDO::getUpdateTime, olderThan)
                .orderByAsc(DatasetSyncTaskDO::getId)
                .last("LIMIT " + limit));
    }

    /**
     * 任务分页（同步任务列表）
     */
    default PageResult<DatasetSyncTaskDO> selectPage(DatasetSyncTaskPageReqVO reqVO) {
        return selectPage(reqVO, new LambdaQueryWrapper<DatasetSyncTaskDO>()
                .eq(reqVO.getDatasetId() != null, DatasetSyncTaskDO::getDatasetId, reqVO.getDatasetId())
                .eq(reqVO.getVersionId() != null, DatasetSyncTaskDO::getVersionId, reqVO.getVersionId())
                .eq(StringUtils.hasText(reqVO.getTargetRegion()), DatasetSyncTaskDO::getTargetRegion, reqVO.getTargetRegion())
                .eq(StringUtils.hasText(reqVO.getStatus()), DatasetSyncTaskDO::getStatus, reqVO.getStatus())
                .orderByDesc(DatasetSyncTaskDO::getId));
    }
}

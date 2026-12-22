package com.deepway.adc.data.management.dal.mysql.dataset;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetImportJobDO;
import com.deepway.adc.data.management.enums.dataset.DatasetImportJobStatusEnum;
import com.deepway.adc.framework.mybatis.core.mapper.BaseMapperX;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Update;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 数据集导入任务 Mapper
 */
@Mapper
public interface DatasetImportJobMapper extends BaseMapperX<DatasetImportJobDO> {

    /**
     * 查询指定状态的导入任务，按 版本 → 轮次数值 → id 排序（保证同版本排队任务按轮次顺序提交，
     * 配合 CAS 串行闸门实现按轮次逐个执行），最多 limit 条
     */
    default List<DatasetImportJobDO> selectListByStatus(String status, int limit) {
        return selectList(new LambdaQueryWrapper<DatasetImportJobDO>()
                .eq(DatasetImportJobDO::getStatus, status)
                .last("ORDER BY version_id, CAST(round AS INTEGER), id LIMIT " + limit));
    }

    /**
     * 查询心跳超时的 RUNNING 任务
     *
     * @param threshold 心跳早于该时间视为超时
     */
    default List<DatasetImportJobDO> selectRunningTimeout(LocalDateTime threshold, int limit) {
        return selectList(new LambdaQueryWrapper<DatasetImportJobDO>()
                .eq(DatasetImportJobDO::getStatus, "RUNNING")
                .and(w -> w.isNull(DatasetImportJobDO::getHeartbeatTime)
                        .or().lt(DatasetImportJobDO::getHeartbeatTime, threshold))
                .orderByAsc(DatasetImportJobDO::getId)
                .last("LIMIT " + limit));
    }

    /**
     * CAS：PENDING → RUNNING，同时写入 start_time / heartbeat_time。
     * QUEUED 任务不在此列，必须先由前序任务成功后晋升为 PENDING，保证同版本按轮次顺序逐个执行。
     *
     * @return 影响行数（1 表示抢占成功）
     */
    @Update("UPDATE dm_dataset_import_job SET status = 'RUNNING', start_time = #{now}, heartbeat_time = #{now} "
            + "WHERE id = #{id} AND status = 'PENDING' AND deleted = 0")
    int casPendingToRunning(@Param("id") Long id, @Param("now") LocalDateTime now);

    /**
     * CAS：QUEUED → PENDING（前序轮次任务成功后，排队任务晋升为可调度）
     *
     * @return 影响行数（1 表示晋升成功）
     */
    @Update("UPDATE dm_dataset_import_job SET status = 'PENDING' WHERE id = #{id} AND status = 'QUEUED' AND deleted = 0")
    int casQueuedToPending(@Param("id") Long id);

    /**
     * 查询某版本下指定轮次是否已有未失败的任务（PENDING/QUEUED/RUNNING/SUCCESS），用于排队去重；
     * FAILED 任务不计入，允许失败后轮次重新导入
     */
    default boolean existsByVersionIdAndRound(Long versionId, String round) {
        return selectCount(new LambdaQueryWrapper<DatasetImportJobDO>()
                .eq(DatasetImportJobDO::getVersionId, versionId)
                .eq(DatasetImportJobDO::getRound, round)
                .in(DatasetImportJobDO::getStatus,
                        DatasetImportJobStatusEnum.PENDING.getStatus(),
                        DatasetImportJobStatusEnum.QUEUED.getStatus(),
                        DatasetImportJobStatusEnum.RUNNING.getStatus(),
                        DatasetImportJobStatusEnum.SUCCESS.getStatus())) > 0;
    }

    /**
     * 查询某版本下最新一条未失败任务（轮次数值最大，不含 FAILED），
     * 用于判断该版本已覆盖/正在同步的最大轮次
     */
    default DatasetImportJobDO selectLatestByVersionId(Long versionId) {
        return selectOne(new LambdaQueryWrapper<DatasetImportJobDO>()
                .eq(DatasetImportJobDO::getVersionId, versionId)
                .in(DatasetImportJobDO::getStatus,
                        DatasetImportJobStatusEnum.PENDING.getStatus(),
                        DatasetImportJobStatusEnum.QUEUED.getStatus(),
                        DatasetImportJobStatusEnum.RUNNING.getStatus(),
                        DatasetImportJobStatusEnum.SUCCESS.getStatus())
                .last("ORDER BY CAST(round AS INTEGER) DESC, id DESC LIMIT 1"));
    }

    /**
     * 查询某版本下排队中（QUEUED）的最小轮次任务（等待前序轮次完成后晋升触发）
     */
    default DatasetImportJobDO selectNextQueuedByVersionId(Long versionId) {
        // round 为字符串存储，按数值排序（CAST），避免 "10" 排在 "2" 前
        return selectOne(new LambdaQueryWrapper<DatasetImportJobDO>()
                .eq(DatasetImportJobDO::getVersionId, versionId)
                .eq(DatasetImportJobDO::getStatus, DatasetImportJobStatusEnum.QUEUED.getStatus())
                .last("ORDER BY CAST(round AS INTEGER) ASC, id ASC LIMIT 1"));
    }

    /**
     * CAS：RUNNING（心跳超时）→ PENDING，清空 start_time / heartbeat_time
     *
     * @return 影响行数
     */
    @Update("UPDATE dm_dataset_import_job SET status = 'PENDING', start_time = NULL, heartbeat_time = NULL "
            + "WHERE id = #{id} AND status = 'RUNNING' AND deleted = 0 "
            + "AND (heartbeat_time IS NULL OR heartbeat_time < #{threshold})")
    int casRunningToPendingIfTimeout(@Param("id") Long id, @Param("threshold") LocalDateTime threshold);

    /**
     * CAS 推进导入进度/完成状态（fencing 与 casMarkFailed 同模式）：
     * 仅当任务仍为 RUNNING 且 start_time 未变（未被僵尸恢复重置/重新抢占）时生效；
     * total_count / status / end_time 传 NULL 时保留原值（COALESCE）
     *
     * @return 影响行数（0 表示本线程已失去任务所有权，应立即终止分页）
     */
    @Update("UPDATE dm_dataset_import_job SET page_index = #{pageIndex}, processed_count = #{processedCount}, "
            + "success_count = #{successCount}, failed_count = #{failedCount}, heartbeat_time = #{heartbeatTime}, "
            + "total_count = COALESCE(#{totalCount}, total_count), status = COALESCE(#{status}, status), "
            + "end_time = COALESCE(#{endTime}, end_time) "
            + "WHERE id = #{id} AND status = 'RUNNING' AND start_time = #{startTime} AND deleted = 0")
    int casUpdateProgress(@Param("id") Long id, @Param("startTime") LocalDateTime startTime,
                          @Param("pageIndex") Integer pageIndex, @Param("processedCount") Integer processedCount,
                          @Param("successCount") Integer successCount, @Param("failedCount") Integer failedCount,
                          @Param("heartbeatTime") LocalDateTime heartbeatTime,
                          @Param("totalCount") Integer totalCount,
                          @Param("status") String status, @Param("endTime") LocalDateTime endTime);

    /**
     * CAS 标记失败：仅当任务仍为 RUNNING 且 start_time 未变（未被超时重置/重新抢占）时才置 FAILED，
     * 防止僵尸线程收尾时把已被定时任务重置并重跑的任务误覆盖为 FAILED
     *
     * @return 影响行数（0 表示任务已被重置/重跑，本次失败结果丢弃）
     */
    @Update("UPDATE dm_dataset_import_job SET status = 'FAILED', error_message = #{errorMessage}, end_time = #{endTime} "
            + "WHERE id = #{id} AND status = 'RUNNING' AND start_time = #{startTime} AND deleted = 0")
    int casMarkFailed(@Param("id") Long id, @Param("startTime") LocalDateTime startTime,
                      @Param("errorMessage") String errorMessage, @Param("endTime") LocalDateTime endTime);

    /**
     * 记录导入完成自动发布失败原因（任务保持 SUCCESS，仅供人工排查）
     */
    @Update("UPDATE dm_dataset_import_job SET error_message = #{errorMessage} "
            + "WHERE id = #{id} AND deleted = 0")
    int updatePublishError(@Param("id") Long id, @Param("errorMessage") String errorMessage);

    /**
     * 批量查询多个数据集的导入任务，按 数据集 → 轮次数值 → id 排序
     */
    default List<DatasetImportJobDO> selectListByDatasetIds(java.util.Collection<Long> datasetIds) {
        if (datasetIds == null || datasetIds.isEmpty()) {
            return List.of();
        }
        return selectList(new LambdaQueryWrapper<DatasetImportJobDO>()
                .in(DatasetImportJobDO::getDatasetId, datasetIds)
                .last("ORDER BY dataset_id, CAST(round AS INTEGER), id"));
    }

    /**
     * 查询某数据集下是否存在未完成的导入任务（PENDING/QUEUED/RUNNING，跨所有版本）
     */
    default DatasetImportJobDO selectActiveByDatasetId(Long datasetId) {
        return selectOne(new LambdaQueryWrapper<DatasetImportJobDO>()
                .eq(DatasetImportJobDO::getDatasetId, datasetId)
                .in(DatasetImportJobDO::getStatus,
                        DatasetImportJobStatusEnum.PENDING.getStatus(),
                        DatasetImportJobStatusEnum.QUEUED.getStatus(),
                        DatasetImportJobStatusEnum.RUNNING.getStatus())
                .orderByDesc(DatasetImportJobDO::getId)
                .last("LIMIT 1"));
    }

    /**
     * 查询某数据集下指定轮次的最新一条未失败任务（PENDING/QUEUED/RUNNING/SUCCESS，跨所有版本）。
     * 用于按指定轮次同步时判断该轮次是否已导入/正在导入；FAILED 不计入（允许失败后重导）。
     */
    default DatasetImportJobDO selectLatestByDatasetIdAndRound(Long datasetId, String round) {
        return selectOne(new LambdaQueryWrapper<DatasetImportJobDO>()
                .eq(DatasetImportJobDO::getDatasetId, datasetId)
                .eq(DatasetImportJobDO::getRound, round)
                .in(DatasetImportJobDO::getStatus,
                        DatasetImportJobStatusEnum.PENDING.getStatus(),
                        DatasetImportJobStatusEnum.QUEUED.getStatus(),
                        DatasetImportJobStatusEnum.RUNNING.getStatus(),
                        DatasetImportJobStatusEnum.SUCCESS.getStatus())
                .orderByDesc(DatasetImportJobDO::getId)
                .last("LIMIT 1"));
    }

    /**
     * 查询某版本下是否存在未完成的导入任务（PENDING/QUEUED/RUNNING）
     */
    default DatasetImportJobDO selectActiveByVersionId(Long versionId) {
        return selectOne(new LambdaQueryWrapper<DatasetImportJobDO>()
                .eq(DatasetImportJobDO::getVersionId, versionId)
                .in(DatasetImportJobDO::getStatus,
                        DatasetImportJobStatusEnum.PENDING.getStatus(),
                        DatasetImportJobStatusEnum.QUEUED.getStatus(),
                        DatasetImportJobStatusEnum.RUNNING.getStatus())
                .orderByDesc(DatasetImportJobDO::getId)
                .last("LIMIT 1"));
    }

    /**
     * 查询阻塞版本发布的导入任务：优先 RUNNING，否则取轮次最小的 PENDING/QUEUED
     */
    default DatasetImportJobDO selectBlockingByVersionId(Long versionId) {
        return selectOne(new LambdaQueryWrapper<DatasetImportJobDO>()
                .eq(DatasetImportJobDO::getVersionId, versionId)
                .in(DatasetImportJobDO::getStatus,
                        DatasetImportJobStatusEnum.PENDING.getStatus(),
                        DatasetImportJobStatusEnum.QUEUED.getStatus(),
                        DatasetImportJobStatusEnum.RUNNING.getStatus())
                .last("ORDER BY CASE status WHEN 'RUNNING' THEN 0 WHEN 'PENDING' THEN 1 ELSE 2 END, "
                        + "CAST(round AS INTEGER) ASC, id ASC LIMIT 1"));
    }

    /**
     * 统计某版本下排队中（QUEUED）的任务数
     */
    default long countQueuedByVersionId(Long versionId) {
        return selectCount(new LambdaQueryWrapper<DatasetImportJobDO>()
                .eq(DatasetImportJobDO::getVersionId, versionId)
                .eq(DatasetImportJobDO::getStatus, DatasetImportJobStatusEnum.QUEUED.getStatus()));
    }

    /**
     * 查询某版本下是否存在可执行中的任务（PENDING/RUNNING，不含 QUEUED）
     */
    default boolean existsPendingOrRunningByVersionId(Long versionId) {
        return selectCount(new LambdaQueryWrapper<DatasetImportJobDO>()
                .eq(DatasetImportJobDO::getVersionId, versionId)
                .in(DatasetImportJobDO::getStatus,
                        DatasetImportJobStatusEnum.PENDING.getStatus(),
                        DatasetImportJobStatusEnum.RUNNING.getStatus())) > 0;
    }

    /**
     * 逻辑删除某数据集下未完成的导入任务（PENDING/QUEUED/RUNNING，跨所有版本）。
     * 数据集删除时调用：调度定时任务按 status 查询会自动过滤 deleted=1，不会再拉起已删数据集的任务；
     * RUNNING 任务进行中的分页 CAS（casUpdateProgress 带 deleted=0 条件）影响 0 行，
     * worker 抛 ImportJobOwnershipLostException 优雅退出，不会继续写入已删数据集
     *
     * @return 删除的任务数
     */
    default int deleteActiveByDatasetId(Long datasetId) {
        return delete(new LambdaQueryWrapper<DatasetImportJobDO>()
                .eq(DatasetImportJobDO::getDatasetId, datasetId)
                .in(DatasetImportJobDO::getStatus,
                        DatasetImportJobStatusEnum.PENDING.getStatus(),
                        DatasetImportJobStatusEnum.QUEUED.getStatus(),
                        DatasetImportJobStatusEnum.RUNNING.getStatus()));
    }

}

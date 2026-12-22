package com.deepway.adc.data.management.dal.mysql.dataset;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.LambdaUpdateWrapper;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetVersionDO;
import com.deepway.adc.data.management.enums.dataset.DatasetVersionStatusEnum;
import com.deepway.adc.data.management.util.StoragePathUtil;
import com.deepway.adc.framework.mybatis.core.mapper.BaseMapperX;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Update;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 数据集版本 Mapper
 */
@Mapper
public interface DatasetVersionMapper extends BaseMapperX<DatasetVersionDO> {

    default List<DatasetVersionDO> selectListByDatasetId(Long datasetId) {
        return selectList(new LambdaQueryWrapper<DatasetVersionDO>()
                .eq(DatasetVersionDO::getDatasetId, datasetId)
                .orderByDesc(DatasetVersionDO::getId));
    }

    default DatasetVersionDO selectByDatasetIdAndVersionNo(Long datasetId, String versionNo) {
        return selectOne(new LambdaQueryWrapper<DatasetVersionDO>()
                .eq(DatasetVersionDO::getDatasetId, datasetId)
                .eq(DatasetVersionDO::getVersionNo, versionNo));
    }

    default List<DatasetVersionDO> selectListByDatasetIds(java.util.Collection<Long> datasetIds) {
        if (datasetIds == null || datasetIds.isEmpty()) {
            return java.util.Collections.emptyList();
        }
        return selectList(new LambdaQueryWrapper<DatasetVersionDO>()
                .in(DatasetVersionDO::getDatasetId, datasetIds));
    }

    /**
     * 批量查询多个数据集下已发布（RELEASED）的版本：仅取展示所需列，避免 SELECT *
     */
    default List<DatasetVersionDO> selectReleasedListByDatasetIds(java.util.Collection<Long> datasetIds) {
        if (datasetIds == null || datasetIds.isEmpty()) {
            return java.util.Collections.emptyList();
        }
        return selectList(new LambdaQueryWrapper<DatasetVersionDO>()
                .select(DatasetVersionDO::getId,
                        DatasetVersionDO::getDatasetId,
                        DatasetVersionDO::getVersionNo,
                        DatasetVersionDO::getItemCount,
                        DatasetVersionDO::getUseType,
                        DatasetVersionDO::getPreheatStatus)
                .in(DatasetVersionDO::getDatasetId, datasetIds)
                .eq(DatasetVersionDO::getStatus, DatasetVersionStatusEnum.RELEASED.getStatus())
                .orderByDesc(DatasetVersionDO::getId));
    }

    /**
     * 查询预热进行中的版本（PENDING / RUNNING），供定时任务轮询仿真平台刷新状态
     */
    default List<DatasetVersionDO> selectInflightPreheatVersions(java.util.Collection<String> statuses, int limit) {
        return selectList(new LambdaQueryWrapper<DatasetVersionDO>()
                .in(DatasetVersionDO::getPreheatStatus, statuses)
                .orderByAsc(DatasetVersionDO::getId)
                .last("LIMIT " + limit));
    }

    default List<DatasetVersionDO> selectTerminalPreheatVersionsAfter(
            long afterId, int limit) {
        return selectList(new LambdaQueryWrapper<DatasetVersionDO>()
                .in(DatasetVersionDO::getPreheatStatus,
                        List.of("SUCCEEDED", "PARTIAL", "FAILED", "CANCELLED"))
                .gt(DatasetVersionDO::getId, afterId)
                .orderByAsc(DatasetVersionDO::getId)
                .last("LIMIT " + limit));
    }

    /**
     * 统计指定状态的版本数
     */
    default Long countByStatus(String status) {
        return selectCount(new LambdaQueryWrapper<DatasetVersionDO>()
                .eq(DatasetVersionDO::getStatus, status));
    }

    default DatasetVersionDO selectById(Long id) {
        return selectOne(new LambdaQueryWrapper<DatasetVersionDO>()
                .eq(DatasetVersionDO::getId, id));
    }

    /**
     * 查询指定数据集下版本号最大的版本。
     * 版本号按数值排序（v10 > v9），不能按字符串排序（否则 v9 会被误判为最大值，
     * 新建版本生成 v10 时与已有 v10 撞 (dataset_id, version_no) 唯一索引）
     */
    default DatasetVersionDO selectByDatasetIdAndMaxVersionNo(Long datasetId) {
        return selectOne(new LambdaQueryWrapper<DatasetVersionDO>()
                .eq(DatasetVersionDO::getDatasetId, datasetId)
                .ne(DatasetVersionDO::getStatus, DatasetVersionStatusEnum.BUILDING.getStatus())
                .last("ORDER BY CAST(SUBSTRING(version_no FROM '^v?([0-9]+)$') AS BIGINT) DESC, id DESC LIMIT 1"));
    }

    /**
     * 查询指定数据集下版本号小于给定数值的最近一个非 BUILDING 版本（版本号按数值比较），
     * 用于计算「当前版本相对上一版本新增条目」的基线版本
     *
     * @param datasetId  数据集 ID
     * @param versionNum 当前版本号数值（如 v3 传 3）
     */
    default DatasetVersionDO selectPrevVersionByVersionNum(Long datasetId, int versionNum) {
        return selectOne(new LambdaQueryWrapper<DatasetVersionDO>()
                .eq(DatasetVersionDO::getDatasetId, datasetId)
                .ne(DatasetVersionDO::getStatus, DatasetVersionStatusEnum.BUILDING.getStatus())
                .apply("CAST(SUBSTRING(version_no FROM '^v?([0-9]+)$') AS BIGINT) < {0}", versionNum)
                .last("ORDER BY CAST(SUBSTRING(version_no FROM '^v?([0-9]+)$') AS BIGINT) DESC, id DESC LIMIT 1"));
    }

    /**
     * 查询指定数据集下处于 BUILDING（草稿）状态的版本（一个数据集最多一个）
     */
    default DatasetVersionDO selectBuildingByDatasetId(Long datasetId) {
        return selectOne(new LambdaQueryWrapper<DatasetVersionDO>()
                .eq(DatasetVersionDO::getDatasetId, datasetId)
                .eq(DatasetVersionDO::getStatus, DatasetVersionStatusEnum.BUILDING.getStatus())
                .last("LIMIT 1"));
    }

    /**
     * CAS 更新版本状态：仅当当前状态等于 expectedStatus 时更新为 newStatus
     *
     * @return 影响行数
     */
    default int updateStatus(Long id, String expectedStatus, String newStatus) {
        return update(null, new LambdaUpdateWrapper<DatasetVersionDO>()
                .eq(DatasetVersionDO::getId, id)
                .eq(DatasetVersionDO::getStatus, expectedStatus)
                .set(DatasetVersionDO::getStatus, newStatus));
    }

    /**
     * 全量回填 item_count 与 total_size_bytes（单次聚合扫描）。
     * 仅用于低频场景：手动移除条目后、版本复制条目后；导入分页写入请用 {@link #incrementItemStats}
     */
    @Update("UPDATE dm_dataset_version v SET " +
            "item_count = COALESCE(s.cnt, 0), " +
            "total_size_bytes = COALESCE(s.sz, 0) " +
            "FROM (SELECT COUNT(*) AS cnt, COALESCE(SUM(item_size_bytes), 0) AS sz " +
            "      FROM dm_dataset_item WHERE version_id = #{versionId} AND deleted = 0) s " +
            "WHERE v.id = #{versionId}")
    int recalcItemStats(@Param("versionId") Long versionId);

    /**
     * 增量累加版本条目数与总大小（导入分页/批量加入时使用，O(1) 无扫描）
     */
    @Update("UPDATE dm_dataset_version SET " +
            "item_count = COALESCE(item_count, 0) + #{addedCount}, " +
            "total_size_bytes = COALESCE(total_size_bytes, 0) + #{addedSize} " +
            "WHERE id = #{versionId}")
    int incrementItemStats(@Param("versionId") Long versionId,
                           @Param("addedCount") int addedCount,
                           @Param("addedSize") long addedSize);

    /**
     * 冻结版本：一次性 CAS BUILDING -> RELEASED 并回填冻结/发布字段与使用类型（单条 SQL，无需外层事务）；
     * useType 为空时不覆盖已有值
     *
     * @return 影响行数，0 表示状态已变更
     */
    default int casFreeze(Long id, int itemCount, Long totalSizeBytes,
                          String manifestUri, String manifestChecksum,
                          String statistics, LocalDateTime freezeTime, String useType) {
        // update(null, wrapper) 绕过 StoragePathInterceptor，写前手动按入库口径规范化 manifest 路径
        String normalizedManifestUri = StoragePathUtil.normalize(manifestUri);
        return update(null, new LambdaUpdateWrapper<DatasetVersionDO>()
                .eq(DatasetVersionDO::getId, id)
                .eq(DatasetVersionDO::getStatus, DatasetVersionStatusEnum.BUILDING.getStatus())
                .set(DatasetVersionDO::getStatus, DatasetVersionStatusEnum.RELEASED.getStatus())
                .set(DatasetVersionDO::getItemCount, itemCount)
                .set(DatasetVersionDO::getTotalSizeBytes, totalSizeBytes)
                .set(DatasetVersionDO::getManifestUri, normalizedManifestUri)
                .set(DatasetVersionDO::getManifestChecksum, manifestChecksum)
                .set(DatasetVersionDO::getStatistics, statistics)
                .set(DatasetVersionDO::getFreezeTime, freezeTime)
                .set(DatasetVersionDO::getReleaseTime, freezeTime)
                .set(useType != null, DatasetVersionDO::getUseType, useType));
    }

    /**
     * 回填版本挖掘轮次号：仅当新轮次数值更大（或原值为空）时更新，
     * 防止高轮次已导入后补导低轮次把版本轮次标记回退
     *
     * @return 影响行数
     */
    @Update("UPDATE dm_dataset_version SET mining_round = #{round} "
            + "WHERE id = #{versionId} AND deleted = 0 "
            + "AND (mining_round IS NULL OR CAST(#{round} AS INTEGER) > CAST(mining_round AS INTEGER))")
    int updateMiningRoundIfGreater(@Param("versionId") Long versionId, @Param("round") String round);
}

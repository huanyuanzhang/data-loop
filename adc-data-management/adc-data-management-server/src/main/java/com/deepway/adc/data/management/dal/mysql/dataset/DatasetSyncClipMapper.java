package com.deepway.adc.data.management.dal.mysql.dataset;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.deepway.adc.data.management.controller.admin.dataset.sync.vo.DatasetSyncTaskClipPageReqVO;
import com.deepway.adc.data.management.dal.dataobject.dataset.DatasetSyncClipDO;
import com.deepway.adc.framework.common.pojo.PageResult;
import com.deepway.adc.framework.mybatis.core.mapper.BaseMapperX;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;
import org.springframework.util.StringUtils;

import java.util.Collection;
import java.util.List;

/**
 * 数据集跨云同步 Clip 明细 Mapper
 */
@Mapper
public interface DatasetSyncClipMapper extends BaseMapperX<DatasetSyncClipDO> {

    /**
     * 单条 INSERT 的最大行数：每行 10 个绑定参数，PG 单语句参数上限 65535，取 2000 留安全余量
     */
    int INSERT_MAX_ROWS_PER_BATCH = 2000;

    default int insertBatchIgnoreConflict(List<DatasetSyncClipDO> clips) {
        if (clips == null || clips.isEmpty()) {
            return 0;
        }
        int total = 0;
        for (int i = 0; i < clips.size(); i += INSERT_MAX_ROWS_PER_BATCH) {
            total += insertBatchIgnoreConflictOnce(
                    clips.subList(i, Math.min(i + INSERT_MAX_ROWS_PER_BATCH, clips.size())));
        }
        return total;
    }

    @Insert("<script>" +
            "INSERT INTO dm_dataset_sync_clip " +
            "(tenant_id, task_id, target_region, clip_no, source_uri, target_uri, status, attempt, total_bytes, error_message, creator, create_time, deleted) VALUES " +
            "<foreach collection='clips' item='c' separator=','>" +
            "(#{c.tenantId}, #{c.taskId}, #{c.targetRegion}, #{c.clipNo}, #{c.sourceUri}, #{c.targetUri}, " +
            "#{c.status}, #{c.attempt}, #{c.totalBytes}, #{c.errorMessage}, #{c.creator}, NOW(), 0)" +
            "</foreach>" +
            " ON CONFLICT DO NOTHING" +
            "</script>")
    int insertBatchIgnoreConflictOnce(@Param("clips") List<DatasetSyncClipDO> clips);

    /**
     * 跨任务成功记录判定（未同步判定接口 + 消费幂等的查询入口）：
     * 按 clip_no 命中候选后由调用方比对 source_uri
     */
    default List<DatasetSyncClipDO> selectSucceededByClipNos(Long tenantId, String targetRegion,
                                                             Collection<String> clipNos) {
        return selectList(new LambdaQueryWrapper<DatasetSyncClipDO>()
                .select(DatasetSyncClipDO::getClipNo, DatasetSyncClipDO::getSourceUri)
                .eq(DatasetSyncClipDO::getTenantId, tenantId)
                .eq(DatasetSyncClipDO::getTargetRegion, targetRegion)
                .eq(DatasetSyncClipDO::getStatus, "SUCCEEDED")
                .in(DatasetSyncClipDO::getClipNo, clipNos));
    }

    /**
     * 单条 UPDATE ... FROM VALUES 的最大行数：每行 3 个绑定参数，PG 单语句参数上限 65535，取 2000 留安全余量
     */
    int UPDATE_MAX_ROWS_PER_BATCH = 2000;

    /**
     * 批量终态落库（按 {@link #UPDATE_MAX_ROWS_PER_BATCH} 分批，避免单条消息结果过多触发 PG 参数上限）；
     * 返回实际流转行数合计，调用方据此决定是否重算计数。
     */
    default int updateTerminalStatusBatch(Long taskId, Integer attempt, List<SyncResultRow> results) {
        if (results == null || results.isEmpty()) {
            return 0;
        }
        int total = 0;
        for (int i = 0; i < results.size(); i += UPDATE_MAX_ROWS_PER_BATCH) {
            total += updateTerminalStatusBatchOnce(taskId, attempt,
                    results.subList(i, Math.min(i + UPDATE_MAX_ROWS_PER_BATCH, results.size())));
        }
        return total;
    }

    /**
     * MQ 批量终态落库：整批 UPDATE FROM VALUES。
     * 显式限定本 attempt（拦截旧 attempt 迟到消息）+ 仅 PENDING 可流转（终态不回退）。
     * target_uri 仅在终态为 SUCCEEDED / SKIPPED 时随值写入（v.target_uri 非空），其余保持原值（多为 NULL），
     * 避免未确认落目标端就展示目标路径造成误解。
     */
    @Update("<script>" +
            "UPDATE dm_dataset_sync_clip c SET status = v.status, error_message = v.error_message, " +
            "target_uri = COALESCE(v.target_uri, c.target_uri), " +
            "update_time = NOW() " +
            "FROM (VALUES " +
            "<foreach collection='results' item='r' separator=','>" +
            "(#{r.clipNo}::varchar, #{r.status}::varchar, #{r.errorMessage}::varchar, #{r.targetUri}::varchar)" +
            "</foreach>" +
            ") AS v(clip_no, status, error_message, target_uri) " +
            "WHERE c.task_id = #{taskId} AND c.deleted = 0 AND c.attempt = #{attempt} " +
            "AND c.status = 'PENDING' AND c.clip_no = v.clip_no" +
            "</script>")
    int updateTerminalStatusBatchOnce(@Param("taskId") Long taskId, @Param("attempt") Integer attempt,
                                      @Param("results") List<SyncResultRow> results);

    /**
     * 重试：FAILED / PENDING / CANCELLED 行重置回 PENDING（attempt 由任务行统一 +1 后带入）；
     * CANCELLED 是取消时由 PENDING 转来的，重试需一并复活，否则行永远停在 CANCELLED 导致任务伪成功；
     * SUCCEEDED / SKIPPED 行保留不动
     */
    @Update("UPDATE dm_dataset_sync_clip SET status = 'PENDING', attempt = #{attempt}, " +
            "error_message = NULL, update_time = NOW() " +
            "WHERE task_id = #{taskId} AND deleted = 0 AND status IN ('FAILED','PENDING','CANCELLED')")
    int resetForRetry(@Param("taskId") Long taskId, @Param("attempt") Integer attempt);

    /**
     * 删除源路径无法解析的明细行（创建时落「源路径解析失败」/「目标桶映射缺失」，source_uri 为 NULL）。
     * 重试时先删除，交由明细补插按最新 item 数据重新解析重建；否则这些行被重置为 PENDING 后，
     * 即便流水线同步成功，也因 source_uri 为空导致 target_uri 无法计算而违反 chk_sync_clip_success。
     * 物理删除原因：uk_sync_clip(task_id, clip_no) 不含 deleted，逻辑删除会阻止后续重建。
     */
    @Delete("DELETE FROM dm_dataset_sync_clip WHERE task_id = #{taskId} AND source_uri IS NULL")
    int deleteUnresolved(@Param("taskId") Long taskId);

    /**
     * 强制重同步：全部明细行（含 SUCCEEDED / SKIPPED / CANCELLED）重置回 PENDING 并跟随新 attempt；
     * target_uri 一并清空，回到未确认态
     */
    @Update("UPDATE dm_dataset_sync_clip SET status = 'PENDING', attempt = #{attempt}, " +
            "error_message = NULL, target_uri = NULL, update_time = NOW() " +
            "WHERE task_id = #{taskId} AND deleted = 0")
    int resetAllForForceRetry(@Param("taskId") Long taskId, @Param("attempt") Integer attempt);

    /**
     * 取消：PENDING 行置 CANCELLED；SUCCEEDED / SKIPPED 行保留
     */
    @Update("UPDATE dm_dataset_sync_clip SET status = 'CANCELLED', update_time = NOW() " +
            "WHERE task_id = #{taskId} AND deleted = 0 AND status = 'PENDING'")
    int cancelPending(@Param("taskId") Long taskId);

    /**
     * 实例失败通知：本 attempt 的 PENDING 行全部置 FAILED（attempt 守卫，拦截旧 attempt 迟到消息）。
     * 兜底任务（recovery）复用：带 attempt 守卫，避免与重试 attempt+1 并发误伤新 attempt 行。
     */
    @Update("UPDATE dm_dataset_sync_clip SET status = 'FAILED', " +
            "error_message = #{errorMessage}, update_time = NOW() " +
            "WHERE task_id = #{taskId} AND deleted = 0 AND attempt = #{attempt} AND status = 'PENDING'")
    int failAllPendingGuarded(@Param("taskId") Long taskId, @Param("attempt") Integer attempt,
                              @Param("errorMessage") String errorMessage);

    /**
     * 明细聚合五计数（任务表计数的唯一来源）
     */
    @Select("SELECT COUNT(*) AS total, " +
            "COUNT(*) FILTER (WHERE status = 'SKIPPED') AS skipped, " +
            "COUNT(*) FILTER (WHERE status = 'PENDING') AS pending, " +
            "COUNT(*) FILTER (WHERE status = 'SUCCEEDED') AS succeeded, " +
            "COUNT(*) FILTER (WHERE status = 'FAILED') AS failed, " +
            "COUNT(*) FILTER (WHERE status = 'CANCELLED') AS cancelled " +
            "FROM dm_dataset_sync_clip WHERE task_id = #{taskId} AND deleted = 0")
    CountRow aggregateCounts(@Param("taskId") Long taskId);

    /**
     * 是否仍存在未终态明细
     */
    default boolean existsNonTerminal(Long taskId) {
        return selectCount(new LambdaQueryWrapper<DatasetSyncClipDO>()
                .eq(DatasetSyncClipDO::getTaskId, taskId)
                .eq(DatasetSyncClipDO::getStatus, "PENDING")) > 0;
    }

    /**
     * 任务明细分页（进度抽屉），按 id 升序
     */
    default PageResult<DatasetSyncClipDO> selectPageByTaskId(Long taskId, DatasetSyncTaskClipPageReqVO reqVO) {
        return selectPage(reqVO, new LambdaQueryWrapper<DatasetSyncClipDO>()
                .eq(DatasetSyncClipDO::getTaskId, taskId)
                .eq(StringUtils.hasText(reqVO.getStatus()), DatasetSyncClipDO::getStatus, reqVO.getStatus())
                .orderByAsc(DatasetSyncClipDO::getId));
    }

    default List<DatasetSyncClipDO> selectListByTaskId(Long taskId) {
        return selectList(new LambdaQueryWrapper<DatasetSyncClipDO>()
                .eq(DatasetSyncClipDO::getTaskId, taskId)
                .orderByAsc(DatasetSyncClipDO::getId));
    }

    /**
     * 进度抽屉 layout 示例：取首条明细的源/目标地址
     */
    default DatasetSyncClipDO selectFirstByTaskId(Long taskId) {
        return selectOne(new LambdaQueryWrapper<DatasetSyncClipDO>()
                .eq(DatasetSyncClipDO::getTaskId, taskId)
                .orderByAsc(DatasetSyncClipDO::getId)
                .last("LIMIT 1"));
    }

    /**
     * aggregateCounts 的返回载体（MyBatis 按列名映射）
     */
    class CountRow {
        private Long total;
        private Long skipped;
        private Long pending;
        private Long succeeded;
        private Long failed;
        private Long cancelled;

        public Long getTotal() { return total; }
        public void setTotal(Long total) { this.total = total; }
        public Long getSkipped() { return skipped; }
        public void setSkipped(Long skipped) { this.skipped = skipped; }
        public Long getPending() { return pending; }
        public void setPending(Long pending) { this.pending = pending; }
        public Long getSucceeded() { return succeeded; }
        public void setSucceeded(Long succeeded) { this.succeeded = succeeded; }
        public Long getFailed() { return failed; }
        public void setFailed(Long failed) { this.failed = failed; }
        public Long getCancelled() { return cancelled; }
        public void setCancelled(Long cancelled) { this.cancelled = cancelled; }
    }

    /**
     * updateTerminalStatusBatch 的行参数载体
     */
    class SyncResultRow {
        private String clipNo;
        private String status;
        private String errorMessage;
        /**
         * 目标路径：仅当终态为 SUCCEEDED / SKIPPED 且有值时写入，其余传 null 保持原值
         */
        private String targetUri;

        public SyncResultRow(String clipNo, String status, String errorMessage) {
            this(clipNo, status, errorMessage, null);
        }

        public SyncResultRow(String clipNo, String status, String errorMessage, String targetUri) {
            this.clipNo = clipNo;
            this.status = status;
            this.errorMessage = errorMessage;
            this.targetUri = targetUri;
        }

        public String getClipNo() { return clipNo; }
        public String getStatus() { return status; }
        public String getErrorMessage() { return errorMessage; }
        public String getTargetUri() { return targetUri; }
    }

    /**
     * 占位：仅为让上方注解 SQL 的内部类引用在编译期可解析（与 Mapper 同文件组织）
     */
    final class DatasetSyncClipMapperHolder {
        private DatasetSyncClipMapperHolder() {
        }
    }
}

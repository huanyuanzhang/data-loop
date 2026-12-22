package com.deepway.adc.datamini.dal.mapper;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

/**
 * 挖掘任务结果表 Mapper（PostgreSQL，设计文档 3.3）
 * <p>
 * 结果表只存 clip_no 快照；唯一索引 (task_id, clip_no) 跨轮次去重（C5）。
 */
@Mapper
public interface MiningTaskResultMapper {

    /**
     * 批量插入 ON CONFLICT DO NOTHING RETURNING clip_no（D1）：
     * 返回集合即新增集（预览用）；页内先由调用方 distinct。
     * 注意：MyBatis insert 语句只返回影响行数，无法承载 RETURNING 结果集，XML 中必须用 select 标签执行。
     */
    List<String> insertIgnoreReturning(@Param("taskId") Long taskId, @Param("roundNo") int roundNo,
                                       @Param("clipNos") List<String> clipNos);

    /**
     * 全量结果 clipNo 分页（6.6，ORDER BY id ASC 稳定分页，命中 idx_mining_task_result_task_id）
     */
    List<String> selectClipNosByTask(@Param("taskId") Long taskId,
                                     @Param("limit") int limit, @Param("offset") int offset);

    /**
     * 全量结果总数（6.6）
     */
    long countByTask(@Param("taskId") Long taskId);

    /**
     * 截止指定轮次的累计去重 clipNo 分页（6.6 roundNo 口径：round_no &lt;= roundNo，ORDER BY id ASC）
     */
    List<String> selectClipNosByTaskUpToRound(@Param("taskId") Long taskId, @Param("roundNo") int roundNo,
                                              @Param("limit") int limit, @Param("offset") int offset);

    /**
     * 截止指定轮次的累计去重总数（6.6 roundNo 口径）
     */
    long countByTaskUpToRound(@Param("taskId") Long taskId, @Param("roundNo") int roundNo);

    /**
     * 收尾校准用：任务结果表 COUNT(*)（strict-count-on-finish 开启时，4.3 / H7）
     */
    long countByTaskForStrict(@Param("taskId") Long taskId);
}

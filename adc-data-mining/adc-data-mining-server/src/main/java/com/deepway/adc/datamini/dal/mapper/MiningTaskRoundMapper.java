package com.deepway.adc.datamini.dal.mapper;

import com.deepway.adc.datamini.dal.dataobject.MiningTaskRoundDO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

/**
 * 挖掘任务轮次表 Mapper（PostgreSQL，设计文档 3.2）
 * <p>
 * 轮次统计的权威源：页级原子累加 + 心跳 + 收尾 CAS 都走本表。
 */
@Mapper
public interface MiningTaskRoundMapper {

    /**
     * 派发时创建轮次行（与派发 CAS 同事务；幂等，重复派发安全）
     */
    int insertIgnore(@Param("taskId") Long taskId, @Param("roundNo") int roundNo);

    /**
     * 页级原子累加 + 心跳（与结果表插入同事务，C10；本页 0 新增也必须执行，否则心跳停滞被看护误杀）
     */
    int accumulate(@Param("taskId") Long taskId, @Param("roundNo") int roundNo,
                   @Param("hitDelta") long hitDelta, @Param("incrementDelta") long incrementDelta,
                   @Param("nextCursor") String nextCursor);

    /**
     * 轮次行收尾 CAS：RUNNING → SUCCESS（4.3 步骤 2，「只累加一次」的关键抢占点）
     */
    int finishSuccess(@Param("taskId") Long taskId, @Param("roundNo") int roundNo);

    /**
     * 轮次失败收尾：RUNNING → FAILED（4.3.1）
     */
    int finishFailed(@Param("taskId") Long taskId, @Param("roundNo") int roundNo,
                     @Param("errorMsg") String errorMsg);

    /**
     * 按 (task_id, round_no) 单行读取（4.5 最新轮次快路径）
     */
    MiningTaskRoundDO selectByTaskAndRound(@Param("taskId") Long taskId, @Param("roundNo") int roundNo);

    /**
     * 最近 N 轮（6.4 详情轮次历史，按 round_no 倒序）
     */
    List<MiningTaskRoundDO> selectRecentByTaskId(@Param("taskId") Long taskId, @Param("limit") int limit);

    /**
     * 批量取多任务全部轮次（6.5 列表页轮次信息，按任务升序、轮次倒序——最新轮次在前，一次查询避免 N+1）
     */
    List<MiningTaskRoundDO> selectByTaskIds(@Param("taskIds") List<Long> taskIds);

    /**
     * 增量预览追加（D7）：单条 UPDATE 原子判断长度 < maxSize 才拼接，写满后不再追加，
     * 避免 JSONB 反复读-改-写导致无界增长
     */
    int appendPreview(@Param("taskId") Long taskId, @Param("roundNo") int roundNo,
                      @Param("previewJson") String previewJson, @Param("maxSize") int maxSize);

    /**
     * 看护扫描：心跳超时且任务/轮次均 RUNNING 的轮次（4.1.1 步骤 7，C11 必需项）
     */
    List<MiningTaskRoundDO> selectStaleRounds(@Param("staleTimeoutMs") long staleTimeoutMs);

    /**
     * 看护回收：轮次行置 FAILED（心跳超时）
     */
    int markStaleFailed(@Param("taskId") Long taskId, @Param("roundNo") int roundNo,
                        @Param("errorMsg") String errorMsg);
}

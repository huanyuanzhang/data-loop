package com.deepway.adc.datamini.dal.mapper;

import com.deepway.adc.datamini.dal.dataobject.TaggerDispatchBatchDO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

/**
 * 发起批次 Mapper（PostgreSQL dispatch_batch，设计文档 §4.5）
 */
@Mapper
public interface TaggerDispatchBatchMapper {

    /**
     * 插入批次：ON CONFLICT (idempotency_key) DO NOTHING，重复提交同一批次不产生重复 run（§5.3）
     */
    int insertIgnore(TaggerDispatchBatchDO batch);

    /**
     * 按幂等键查询（幂等命中时取已有批次）
     */
    TaggerDispatchBatchDO selectByIdempotencyKey(@Param("idempotencyKey") String idempotencyKey);

    /**
     * 按主键查询
     */
    TaggerDispatchBatchDO selectById(@Param("id") Long id);

    /** 批次汇总结算时加行锁，串行化多 run 的最终重算。 */
    TaggerDispatchBatchDO selectByIdForUpdate(@Param("id") Long id);

    /**
     * 批次状态推进（BUILDING→DISPATCHED / FAILED→重试后 DISPATCHED / 全 run 结算后→SETTLED）
     */
    int updateStatus(@Param("id") Long id,
                     @Param("fromStatus") String fromStatus,
                     @Param("toStatus") String toStatus);

    /**
     * 任务名下批次（实例收尾清点 / 批次查询）
     */
    List<TaggerDispatchBatchDO> selectByTaskId(@Param("taskId") Long taskId);

    /** 发起前记录发送阶段；巡检据此识别无 run_ref 的异常发起。 */
    int markDispatchSending(@Param("id") Long id);

    /** 记录平台响应后的本地受理结果。 */
    int markDispatchState(@Param("id") Long id, @Param("state") String state, @Param("error") String error);

    /** 发起异常收尾的 CAS 认领，避免多个巡检实例重复结算同一批次。 */
    int claimRecovery(@Param("id") Long id);

    /** 扫描超过发起等待窗口、尚未登记 run 的批次。 */
    List<TaggerDispatchBatchDO> selectStaleUnregistered(@Param("timeoutSec") int timeoutSec,
                                                         @Param("limit") int limit);
}

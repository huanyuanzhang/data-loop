package com.deepway.adc.datamini.repository;

import com.deepway.adc.datamini.dal.dataobject.TaggerDispatchBatchDO;
import com.deepway.adc.datamini.dal.mapper.TaggerDispatchBatchMapper;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.util.List;

/**
 * 发起批次 Repository（PostgreSQL dispatch_batch，设计文档 §4.5），
 * 集中封装批次幂等落库、状态机推进与发起异常收尾。
 */
@Repository
public class TaggerDispatchBatchRepository {

    @Resource
    private TaggerDispatchBatchMapper dispatchBatchMapper;

    /**
     * 插入批次：ON CONFLICT (idempotency_key) DO NOTHING，重复提交同一批次不产生重复 run（§5.3）
     */
    public int insertIgnore(TaggerDispatchBatchDO batch) {
        return dispatchBatchMapper.insertIgnore(batch);
    }

    /**
     * 按幂等键查询（幂等命中时取已有批次）
     */
    public TaggerDispatchBatchDO selectByIdempotencyKey(String idempotencyKey) {
        return dispatchBatchMapper.selectByIdempotencyKey(idempotencyKey);
    }

    /**
     * 按主键查询
     */
    public TaggerDispatchBatchDO selectById(Long id) {
        return dispatchBatchMapper.selectById(id);
    }

    /** 批次汇总结算时加行锁，串行化多 run 的最终重算。 */
    public TaggerDispatchBatchDO selectByIdForUpdate(Long id) {
        return dispatchBatchMapper.selectByIdForUpdate(id);
    }

    /**
     * 批次状态推进（BUILDING→DISPATCHED / FAILED→重试后 DISPATCHED / 全 run 结算后→SETTLED）
     */
    public int updateStatus(Long id, String fromStatus, String toStatus) {
        return dispatchBatchMapper.updateStatus(id, fromStatus, toStatus);
    }

    /**
     * 任务名下批次（实例收尾清点 / 批次查询）
     */
    public List<TaggerDispatchBatchDO> selectByTaskId(Long taskId) {
        return dispatchBatchMapper.selectByTaskId(taskId);
    }

    /** 发起前记录发送阶段；巡检据此识别无 run_ref 的异常发起。 */
    public int markDispatchSending(Long id) {
        return dispatchBatchMapper.markDispatchSending(id);
    }

    /** 记录平台响应后的本地受理结果。 */
    public int markDispatchState(Long id, String state, String error) {
        return dispatchBatchMapper.markDispatchState(id, state, error);
    }

    /** 发起异常收尾的 CAS 认领，避免多个巡检实例重复结算同一批次。 */
    public int claimRecovery(Long id) {
        return dispatchBatchMapper.claimRecovery(id);
    }

    /** 扫描超过发起等待窗口、尚未登记 run 的批次。 */
    public List<TaggerDispatchBatchDO> selectStaleUnregistered(int timeoutSec, int limit) {
        return dispatchBatchMapper.selectStaleUnregistered(timeoutSec, limit);
    }
}
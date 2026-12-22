package com.deepway.adc.datamini.service;

/**
 * 挖掘任务派发（4.1.1 步骤 2~3，事务边界 D6）
 * <p>
 * 派发 CAS（PENDING → RUNNING）+ 插入轮次行必须在**同一事务**：若只置 RUNNING 而轮次行缺失，
 * 页级累加会更新 0 行，统计永久为 0 且无心跳可看护。事务提交后才由调度器发送首条消息。
 */
public interface MiningTaskDispatchService {

    /**
     * 派发单个任务：CAS 置 RUNNING + 同事务创建轮次行（幂等，重复派发安全）。
     *
     * @param taskId      待派发任务主键
     * @param totalRounds 本次执行的轮次号，写入轮次行主键
     * @return true = 本次派发成功（可发首条消息）；false = CAS 失败（其他节点/上轮已派发）
     */
    boolean dispatch(Long taskId, Integer totalRounds);
}

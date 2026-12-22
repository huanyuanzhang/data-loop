package com.deepway.adc.datamini.service;

/**
 * 挖掘任务调度编排（4.1.1 步骤 0/2~7 + H18 每日续跑）
 * <p>
 * 两个 {@code @Scheduled} Job 只负责开关判断与调用本 Service，扫描、派发、补偿、看护、续跑
 * 的业务逻辑都在实现里。单任务的 CAS + 轮次行走 {@link MiningTaskDispatchService}（独立 bean，
 * 保证 {@code @Transactional} 代理生效；若把编排与事务方法放进同一个类，内部自调用会绕过代理、
 * 派发不再原子）。
 */
public interface MiningTaskSchedulerService {

    /**
     * 本轮派发：并发闸门 → 扫描 PENDING → 逐任务 CAS + 轮次行 + 发首条消息，失败走补偿。
     * 单任务异常不阻断本轮其余任务。
     */
    void dispatchRound();

    /**
     * 看护回收（4.1.1 步骤 7，C11 必需项）：心跳超时且任务/轮次均 RUNNING → 双 FAILED + 告警。
     * 覆盖「CAS 已提交但消息未发出即崩溃」等补偿代码不可达的场景（H5）。
     */
    void guardStaleRounds();

    /**
     * 相对时间任务每日自动续跑（H18）：扫描 daily_rerun=TRUE 的 SUCCESS/FAILED 任务，逐条复用
     * rerun CAS（轮次 +1 置 PENDING），由派发扫描随即派发；PENDING/RUNNING 被 CAS 的 WHERE
     * 条件天然跳过。
     */
    void rerunRelativeTasks();
}

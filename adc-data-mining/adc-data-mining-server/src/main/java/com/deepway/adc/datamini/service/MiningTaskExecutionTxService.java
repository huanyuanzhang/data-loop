package com.deepway.adc.datamini.service;

import java.util.List;

/**
 * 挖掘任务执行事务方法（设计文档 5.4 事务边界）
 * <p>
 * 独立 bean 承载事务方法，避免执行器内自调用导致 @Transactional 代理失效；
 * 页级落库、收尾、失败收尾三个事务边界与 4.2 / 4.3 / 4.3.1 一一对应。
 */
public interface MiningTaskExecutionTxService {

    /**
     * 页级落库（4.2 步骤 3~5 同一事务）：
     * 结果表批量插入（ON CONFLICT DO NOTHING RETURNING）+ 轮次行原子累加与心跳 + 增量预览追加；
     * 本页 0 新增（全部命中已存在）也必须累加与心跳，否则心跳停滞会被看护误杀（C10）。
     * 事务提交后由执行器发送续页消息（5.3 先落库后发消息）。
     *
     * @param taskId     任务主键
     * @param roundNo    轮次号
     * @param batch      本页 clipNo 列表，允许为空（空列表短路，不发 IN ()）
     * @param nextCursor 下一页游标，写入轮次行供断点续跑
     */
    void insertPageAndAccumulate(Long taskId, int roundNo, List<String> batch, String nextCursor);

    /**
     * 轮次成功收尾（4.3，与任务表汇总同一事务）：
     * 轮次行 CAS（RUNNING → SUCCESS）影响行数 0 = 已被重复消息收尾 → 直接返回，不重复累加任务表；
     * 任务表用增量累加（不是覆盖），strict-count-on-finish 开启时校准为结果表 COUNT(*)（H7 / Q14）。
     *
     * @param taskId         任务主键
     * @param roundNo        轮次号
     * @param roundIncrement 本轮增量条数，strict-count-on-finish 关闭时作为任务表累加值
     * @return true = 本轮 CAS 收尾成功（任务表已汇总置 SUCCESS，提交后由调用方触发钉钉通知）
     */
    boolean finishRound(Long taskId, int roundNo, long roundIncrement);

    /**
     * 轮次失败收尾（4.3.1）：轮次行 + 任务行双 CAS（RUNNING → FAILED），同一事务；
     * 本轮已写入结果表的行不回滚不清理（H7 口径漂移是已知代价）。
     *
     * @param taskId  任务主键
     * @param roundNo 轮次号
     * @param reason  失败原因，落库到轮次行与任务行
     */
    void failTask(Long taskId, int roundNo, String reason);
}

package com.deepway.adc.datamini.mq.message;

/**
 * 挖掘任务 MQ 消息体（设计文档 5.2）— 不可变
 * <p>
 * 链式驱动：首条消息由调度器发出（cursor=null、batchNo=1），续页消息由消费者逐页发送；
 * 消息 Key 用 taskId（仅日志追踪，不参与队列选择，H14）。
 */
public record MiningTaskMessage(
        Long taskId,
        Integer roundNo,
        /** null 表示首页 */
        String cursor,
        /** 页序号（日志追踪/乱序识别；不持久化，不作为丢弃依据，5.3） */
        Integer batchNo,
        /** CREATE | RERUN（仅日志/追踪） */
        String triggerType
) {

    /**
     * 首条消息（调度器派发时构造）
     */
    public static MiningTaskMessage first(Long taskId, int roundNo, String triggerType) {
        return new MiningTaskMessage(taskId, roundNo, null, 1, triggerType);
    }
}

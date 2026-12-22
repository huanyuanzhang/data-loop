package com.deepway.adc.datamini.mq.producer;

import com.deepway.adc.datamini.config.MiningTaskProperties;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.apache.rocketmq.client.apis.producer.SendReceipt;
import org.apache.rocketmq.client.core.RocketMQClientTemplate;
import org.springframework.stereotype.Component;
import com.deepway.adc.datamini.mq.message.MiningTaskMessage;

/**
 * 挖掘任务消息生产者（设计文档 5.2 / 5.3）
 * <p>
 * 封装首条（调度器派发）与续页（消费者链式）消息发送；发送失败抛异常由调用方决策
 * （派发失败 → 补偿回 PENDING；页级失败 → 业务重试）。
 */
@Slf4j
@Component
public class MiningTaskProducer {

    /** bean 名由 rocketmq-v5-client-spring-boot 的 RocketMQAutoConfiguration 写死，去掉 name 会退化成按类型注入 */
    @Resource(name = "rocketMQClientTemplate")
    private RocketMQClientTemplate rocketMqClientTemplate;
    @Resource
    private MiningTaskProperties miningTaskProperties;

    /**
     * 发送首条消息（调度器派发，4.1.1 步骤 4；CAS + 轮次行事务提交后调用）
     */
    public SendReceipt sendFirst(Long taskId, int roundNo, String triggerType) {
        return send(MiningTaskMessage.first(taskId, roundNo, triggerType));
    }

    /**
     * 发送续页消息（消费者链式驱动，4.2 步骤 7；页级落库事务提交后调用）
     */
    public SendReceipt sendNextPage(Long taskId, int roundNo, String cursor, int batchNo) {
        return send(new MiningTaskMessage(taskId, roundNo, cursor, batchNo, null));
    }

    private SendReceipt send(MiningTaskMessage message) {
        String topic = miningTaskProperties.getMq().getTopic();
        String tag = miningTaskProperties.getMq().getTag();
        SendReceipt receipt = rocketMqClientTemplate.syncSendNormalMessage(topic + ":" + tag, message);
        log.info("[mining-task][发送消息] topic={} taskId={} roundNo={} batchNo={} cursor={} receipt={}",
                topic, message.taskId(), message.roundNo(), message.batchNo(), message.cursor(), receipt.getMessageId());
        return receipt;
    }
}

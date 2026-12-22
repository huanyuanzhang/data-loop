package com.deepway.adc.datamini.mq.consumer;

import com.deepway.adc.datamini.config.MiningTaskProperties;
import com.deepway.adc.datamini.framework.exception.MiningTaskFatalException;
import com.deepway.adc.datamini.framework.exception.MiningTaskRetryableException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.Resource;
import lombok.extern.slf4j.Slf4j;
import org.apache.rocketmq.client.annotation.RocketMQMessageListener;
import org.apache.rocketmq.client.apis.consumer.ConsumeResult;
import org.apache.rocketmq.client.apis.message.MessageView;
import org.apache.rocketmq.client.core.RocketMQListener;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;
import com.deepway.adc.datamini.mq.message.MiningTaskMessage;
import com.deepway.adc.datamini.service.support.MiningTaskExecutor;

/**
 * 挖掘任务消息消费者（设计文档 4.2 / 4.7 / 5.3）— 并发消费（CONCURRENTLY）
 * <p>
 * 桥接层：消息反序列化 → 执行器逐页执行；异常按 4.7 矩阵决策：
 * 确定性错误（{@link MiningTaskFatalException}）→ 置 FAILED 不重投；
 * 可重试错误 → 返回 FAILURE 触发 MQ 重投，投递次数超过 {@code max-retry} 后置 FAILED。
 * 链式驱动的幂等由「结果表唯一索引 + 状态/轮次校验 + 轮次行收尾 CAS」三重保障（5.3），
 * 因此不依赖顺序消费（H14）。
 */
@Slf4j
@Component
@ConditionalOnProperty(name = "dataclip.mining-task.mq.enabled",
        havingValue = "true", matchIfMissing = true)
@RocketMQMessageListener(
        topic = "${dataclip.mining-task.mq.topic}",
        tag = "${dataclip.mining-task.mq.tag}",
        consumerGroup = "${dataclip.mining-task.mq.consumer-group}",
        consumptionThreadCount = 4,
        // 默认 3s 覆盖首次建链(DNS+TCP+TLS)+拉取路由的总预算，网络稍慢即 DEADLINE_EXCEEDED 导致启动失败
        requestTimeout = 10)
public class MiningTaskConsumer implements RocketMQListener {

    @Resource
    private MiningTaskExecutor miningTaskExecutor;
    @Resource
    private MiningTaskProperties miningTaskProperties;
    @Resource
    private ObjectMapper objectMapper;

    @Override
    public ConsumeResult consume(MessageView view) {
        MiningTaskMessage msg;
        try {
            String jsonMsg = StandardCharsets.UTF_8.decode(view.getBody()).toString();
            msg = objectMapper.readValue(jsonMsg, MiningTaskMessage.class);
        } catch (Exception e) {
            // 坏消息（非本模块产出/被篡改）：丢弃不重投，避免无限循环
            log.error("[mining-task][消费] 消息反序列化失败丢弃 msgId={}", view.getMessageId(), e);
            return ConsumeResult.SUCCESS;
        }

        try {
            miningTaskExecutor.executeOnePage(msg);
            return ConsumeResult.SUCCESS;
        } catch (MiningTaskFatalException e) {
            // 确定性错误（形态拒绝/dt 缺失/快照损坏）：直接 FAILED，不重试（4.7）
            miningTaskExecutor.failTask(msg, e.getMessage());
            return ConsumeResult.SUCCESS;
        } catch (MiningTaskRetryableException e) {
            return retryOrFail(view, msg, e);
        } catch (RuntimeException e) {
            // DB 抖动等非确定性异常：与源侧抖动同等按可重试处理（4.7）
            return retryOrFail(view, msg, e);
        }
    }

    /**
     * 可重试失败决策：投递次数超过 max-retry → 置 FAILED 并返回 SUCCESS（终止重投）；
     * 否则返回 FAILURE 触发 MQ 重投（业务计数以投递次数近似，4.7 / C11）。
     */
    private ConsumeResult retryOrFail(MessageView view, MiningTaskMessage msg, RuntimeException e) {
        int attempt = view.getDeliveryAttempt();
        if (attempt > miningTaskProperties.getMaxRetry()) {
            log.error("[mining-task][消费] 重试耗尽({}/{}) 置 FAILED taskId={} roundNo={} batchNo={}",
                    attempt, miningTaskProperties.getMaxRetry(), msg.taskId(), msg.roundNo(), msg.batchNo(), e);
            miningTaskExecutor.failTask(msg, "retry exhausted: " + e.getMessage());
            return ConsumeResult.SUCCESS;
        }
        log.warn("[mining-task][消费] 可重试失败(第{}次投递) taskId={} roundNo={} batchNo={}, 返回 FAILURE 重投",
                attempt, msg.taskId(), msg.roundNo(), msg.batchNo(), e);
        return ConsumeResult.FAILURE;
    }
}

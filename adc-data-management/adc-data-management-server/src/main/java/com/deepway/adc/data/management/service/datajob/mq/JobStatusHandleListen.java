package com.deepway.adc.data.management.service.datajob.mq;

import com.deepway.adc.data.management.framework.datalake.config.DataLakeProperties;
import com.deepway.adc.data.management.service.datajob.manager.DataJobStatusFollowManager;
import com.deepway.adc.data.management.service.datajob.model.MqJobStatusFollowMessage;
import com.deepway.adc.framework.tenant.core.context.TenantContextHolder;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.extern.slf4j.Slf4j;
import org.apache.rocketmq.client.annotation.RocketMQMessageListener;
import org.apache.rocketmq.client.apis.consumer.ConsumeResult;
import org.apache.rocketmq.client.apis.message.MessageView;
import org.apache.rocketmq.client.core.RocketMQListener;
import org.slf4j.MDC;
import org.springframework.stereotype.Component;

import jakarta.annotation.Resource;
import java.nio.charset.StandardCharsets;

/**
 * 作业状态关注 MQ 延迟消费者
 * 处理分发重试、提交重试、催促上报、结果通知等延迟消息
 */
@Slf4j
@Component
@RocketMQMessageListener(
        topic = "${adc.datajob.mq-topic-job-status-follow}",
        consumerGroup = "${adc.datajob.mq-consumer-group-job-status-follow}"
)
public class JobStatusHandleListen implements RocketMQListener {

    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper();

    @Resource
    DataJobStatusFollowManager dataJobStatusFollowManager;

    @Resource
    DataLakeProperties dataLakeProperties;

    @Override
    public ConsumeResult consume(MessageView messageView) {
        // MQ 消费者不在 HTTP 请求上下文中，需手动设置租户ID
        TenantContextHolder.setTenantId(dataLakeProperties.getDefaultTenantId());
        try {
            String jsonMsg = StandardCharsets.UTF_8.decode(messageView.getBody()).toString();
            MqJobStatusFollowMessage mqMess = OBJECT_MAPPER.readValue(jsonMsg, MqJobStatusFollowMessage.class);
            MDC.put("uri", mqMess.getReqJobId());
            log.info("start mq job-status follow handle: {}", jsonMsg);
            dataJobStatusFollowManager.handleStatusFollowMess(mqMess);
            log.info("end mq job-status follow handle: success");
            return ConsumeResult.SUCCESS;
        } catch (Exception e) {
            log.error("consume failed, receive job-status follow handle e", e);
            return ConsumeResult.FAILURE;
        } finally {
            TenantContextHolder.clear();
            MDC.remove("uri");
        }
    }
}

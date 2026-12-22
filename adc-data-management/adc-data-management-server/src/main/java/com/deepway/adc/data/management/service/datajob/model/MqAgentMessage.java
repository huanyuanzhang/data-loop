package com.deepway.adc.data.management.service.datajob.model;

import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * MQ Agent 消息（带重试计数）
 */
@EqualsAndHashCode(callSuper = true)
@Data
public class MqAgentMessage extends RetryDelayMqMessage {

    private AgentMessage agentMessage;

    public MqAgentMessage() {}

    public MqAgentMessage(int count, AgentMessage agentMessage) {
        super(count);
        this.agentMessage = agentMessage;
    }
}

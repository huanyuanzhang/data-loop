package com.deepway.adc.data.management.service.datajob.handler;

import com.deepway.adc.data.management.service.datajob.model.AgentMessage;
import com.deepway.adc.data.management.service.datajob.model.AgentPayloadMessage;
import com.deepway.adc.data.management.service.datajob.model.payload.Payload;

/**
 * 消息处理器接口
 */
public interface MessageHandler<REQ extends Payload, RESP extends Payload> {

    /**
     * 获取支持的 action 类型
     */
    String getAction();

    /**
     * 处理消息
     * @param message 接收到的消息
     * @return 响应消息，如果不需要响应返回 null
     */
    AgentMessage handle(AgentMessage message);

    /**
     * 处理消息（业务逻辑）
     */
    AgentPayloadMessage<RESP> doHandle(AgentPayloadMessage<REQ> message);

    /**
     * 转换为负载消息
     */
    AgentPayloadMessage<REQ> convertPayloadMessage(AgentMessage agentMessage);

    /**
     * 负载消息的类型
     */
    Class<REQ> getPayloadClass();

    default boolean needAgentLogin() {
        return true;
    }
}

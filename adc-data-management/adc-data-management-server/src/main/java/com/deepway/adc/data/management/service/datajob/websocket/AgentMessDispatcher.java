package com.deepway.adc.data.management.service.datajob.websocket;

import com.deepway.adc.data.management.service.datajob.enums.ActionType;
import com.deepway.adc.data.management.service.datajob.enums.ErrorCode;
import com.deepway.adc.data.management.service.datajob.handler.MessageHandler;
import com.deepway.adc.data.management.service.datajob.model.AgentMessage;
import com.deepway.adc.data.management.service.datajob.model.payload.Payload;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * 消息分发器，根据action类型将消息分发给对应的处理器
 */
@Component
@Slf4j
public class AgentMessDispatcher {

    private final AgentSessionManager agentSessionManager;

    private final Map<String, MessageHandler<? extends Payload, ? extends Payload>> handlers = new HashMap<>();

    public AgentMessDispatcher(List<MessageHandler<? extends Payload, ? extends Payload>> handlerList, AgentSessionManager agentSessionManager) {
        for (MessageHandler<? extends Payload, ? extends Payload> handler : handlerList) {
            handlers.put(handler.getAction(), handler);
        }
        this.agentSessionManager = agentSessionManager;
    }

    public AgentMessage receive(AgentMessage msg) {
        ActionType actionType = ActionType.fromValue(msg.getAction());
        if (actionType == null) {
            return AgentMessage.errorAckResponse(msg, ErrorCode.ACTION_NOT_FOUND);
        }
        MessageHandler<? extends Payload, ? extends Payload> handler = handlers.get(actionType.getValue());
        if (handler == null) {
            return AgentMessage.errorAckResponse(msg, ErrorCode.ACTION_NOT_IMPLEMENTED);
        }
        String sessionAgentId = agentSessionManager.getAgentId(msg.getSessionId());
        msg.setAgentId(sessionAgentId);
        if (handler.needAgentLogin() && sessionAgentId == null) {
            return AgentMessage.errorAckResponse(msg, ErrorCode.AGENT_NOT_SIGNIN);
        }
        try {
            return handler.handle(msg);
        } catch (Exception be) {
            log.error("消息处理失败 action:{} agentId:{}", msg.getAction(), msg.getAgentId(), be);
            return AgentMessage.errorAckResponse(msg, ErrorCode.HANDLE_FAIL, be.getMessage());
        }
    }
}
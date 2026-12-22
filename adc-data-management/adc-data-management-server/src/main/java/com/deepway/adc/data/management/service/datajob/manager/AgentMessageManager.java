package com.deepway.adc.data.management.service.datajob.manager;

import com.deepway.adc.data.management.service.datajob.model.AgentMessage;
import com.deepway.adc.data.management.service.datajob.websocket.AgentSessionManager;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.WebSocketSession;

import jakarta.annotation.Resource;

/**
 * Agent 消息发送管理器
 * 仅通过 WebSocket 直连发送，失败时返回 false，由定时任务重试
 */
@Component
@Slf4j
public class AgentMessageManager {

    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper();

    @Resource
    public AgentSessionManager agentSessionManager;

    /**
     * 发送 AgentMessage 消息（仅 WS 直发）
     *
     * @return true 发送成功，false agent 不在线或发送失败
     */
    public boolean send(AgentMessage agentMessage) {
        String msgJson = null;
        try {
            msgJson = OBJECT_MAPPER.writeValueAsString(agentMessage);
        } catch (JsonProcessingException ignored) {
        }
        log.info("agent send: agentId={}, action={}, msg={}", agentMessage.getAgentId(), agentMessage.getAction(), msgJson != null ? msgJson : agentMessage);

        WebSocketSession webSocketSession = agentSessionManager.getAgentSession(agentMessage.getAgentId());
        if (webSocketSession == null) {
            log.info("agent not online, skip ws send, agentId:{}", agentMessage.getAgentId());
            return false;
        }
        agentMessage.setSessionId(webSocketSession.getId());
        boolean sendSucc = agentSessionManager.sendMessage(webSocketSession, agentMessage);
        if (sendSucc) {
            log.info("agent send success, agentId:{}, action:{}", agentMessage.getAgentId(), agentMessage.getAction());
        } else {
            log.warn("agent send fail, agentId:{}, action:{}", agentMessage.getAgentId(), agentMessage.getAction());
        }
        return sendSucc;
    }
}

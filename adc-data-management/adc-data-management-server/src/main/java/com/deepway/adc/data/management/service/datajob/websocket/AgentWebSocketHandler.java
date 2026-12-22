package com.deepway.adc.data.management.service.datajob.websocket;

import com.deepway.adc.data.management.framework.datalake.config.DataLakeProperties;
import com.deepway.adc.data.management.service.datajob.enums.ErrorCode;
import com.deepway.adc.data.management.service.datajob.model.AgentMessage;
import com.deepway.adc.framework.tenant.core.context.TenantContextHolder;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.TextWebSocketHandler;

import java.text.SimpleDateFormat;

/**
 * Agent WebSocket 处理器
 */
@Slf4j
@Component
public class AgentWebSocketHandler extends TextWebSocketHandler {

    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper()
            .registerModule(new JavaTimeModule())
            .setDateFormat(new SimpleDateFormat("yyyy-MM-dd HH:mm:ss"))
            .configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, false);

    private final AgentSessionManager sessionManager;
    private final AgentMessDispatcher agentMessDispatcher;
    private final DataLakeProperties dataLakeProperties;

    public AgentWebSocketHandler(AgentSessionManager sessionManager, AgentMessDispatcher agentMessDispatcher,
                                  DataLakeProperties dataLakeProperties) {
        this.sessionManager = sessionManager;
        this.agentMessDispatcher = agentMessDispatcher;
        this.dataLakeProperties = dataLakeProperties;
    }

    @Override
    public void afterConnectionEstablished(WebSocketSession session) throws Exception {
        sessionManager.storeSession(session);
        log.info("新连接已建立: session:{}", session.getId());
    }

    @Override
    protected void handleTextMessage(WebSocketSession session, TextMessage message) throws Exception {
        String payload = message.getPayload();
        log.info("收到agent上报消息: {}-{}", session.getId(), payload);
        AgentMessage reqMess = null;
        // WebSocket 请求不经过 HTTP Filter 链，需手动设置租户上下文
        TenantContextHolder.setTenantId(dataLakeProperties.getDefaultTenantId());
        try {
            reqMess = OBJECT_MAPPER.readValue(payload, AgentMessage.class);
            reqMess.setSessionId(session.getId());
            AgentMessage respMess = agentMessDispatcher.receive(reqMess);
            if (respMess != null) {
                sessionManager.sendMessage(session, respMess);
            }
        } catch (Exception e) {
            log.error("消息处理失败 session:{}", session.getId(), e);
            sessionManager.sendMessage(session, AgentMessage.errorAckResponse(reqMess, ErrorCode.HANDLE_ERROR));
        } finally {
            TenantContextHolder.clear();
        }
    }

    @Override
    public void afterConnectionClosed(WebSocketSession session, CloseStatus status) throws Exception {
        // WebSocket 关连接口也需要租户上下文（removeSession 会触发 offLine DB 操作）
        TenantContextHolder.setTenantId(dataLakeProperties.getDefaultTenantId());
        try {
            sessionManager.removeSession(session.getId());
        } finally {
            TenantContextHolder.clear();
        }
        log.info("连接已断开: session:{}, status: {}", session.getId(), status);
    }
}

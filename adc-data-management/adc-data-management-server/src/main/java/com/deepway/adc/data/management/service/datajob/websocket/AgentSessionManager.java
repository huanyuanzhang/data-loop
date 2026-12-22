package com.deepway.adc.data.management.service.datajob.websocket;

import com.deepway.adc.data.management.service.datajob.handler.ReportEdgeAgentHandleService;
import com.deepway.adc.data.management.service.datajob.model.AgentMessage;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.PingMessage;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;

import jakarta.annotation.PostConstruct;
import jakarta.annotation.Resource;
import java.io.IOException;
import java.text.SimpleDateFormat;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArraySet;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/**
 * Agent 会话管理器
 * 管理 sessionId、agentId 与 WebSocketSession 的映射关系
 */
@Component
@Slf4j
public class AgentSessionManager {

    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper()
            .registerModule(new JavaTimeModule())
            .setDateFormat(new SimpleDateFormat("yyyy-MM-dd HH:mm:ss"))
            .configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, false);

    @Resource
    private ReportEdgeAgentHandleService reportEdgeAgentHandleService;

    /** sessionId -> WebSocketSession */
    private final ConcurrentHashMap<String, WebSocketSession> sessionMap = new ConcurrentHashMap<>();
    /** sessionId -> agentId */
    private final ConcurrentHashMap<String, String> sessionAgentMap = new ConcurrentHashMap<>();
    /** agentId -> WebSocketSession */
    private final ConcurrentHashMap<String, WebSocketSession> agentSessionMap = new ConcurrentHashMap<>();

    /**
     * 每30秒发送 Ping 帧保活，防止 Nginx/K8s 空闲超时断连（默认60s）
     */
//    @PostConstruct
//    public void startHeartbeat() {
//        Executors.newSingleThreadScheduledExecutor(r -> {
//            Thread t = new Thread(r, "ws-heartbeat");
//            t.setDaemon(true);
//            return t;
//        }).scheduleAtFixedRate(() -> sessionMap.forEach((id, session) -> {
//            try {
//                if (session.isOpen()) {
//                    session.sendMessage(new PingMessage());
//                } else {
//                    removeSession(id);
//                }
//            } catch (IOException e) {
//                removeSession(id);
//            }
//        }), 30, 30, TimeUnit.SECONDS);
//        log.info("WebSocket 心跳已启动, 间隔30秒");
//    }

    public void storeSession(WebSocketSession session) {
        int sendTimeLimit = 10 * 1000;
        int bufferSizeLimit = 512 * 1024;
        ConcurrentWebSocketSessionDecorator wrappedSession =
                new ConcurrentWebSocketSessionDecorator(session, sendTimeLimit, bufferSizeLimit);
        sessionMap.put(session.getId(), wrappedSession);
    }

    public void removeSession(String sessionId) {
        // 先获取关联的 agentId
        String agentId = sessionAgentMap.remove(sessionId);
        if (agentId != null) {
            WebSocketSession currentSession = agentSessionMap.get(agentId);
            if (currentSession != null && !sessionId.equals(currentSession.getId())) {
                sessionMap.remove(sessionId);
                log.info("忽略旧连接断开: agentId:{}, session:{}, currentSession:{}", agentId, sessionId, currentSession.getId());
                return;
            }

            agentSessionMap.remove(agentId);
            log.info("Agent 连接断开，执行离线处理: agentId:{}, session:{}", agentId, sessionId);
            // 数据标记下线：更新 EdgeAgent 状态 + 原始数据离线
            try {
                reportEdgeAgentHandleService.offLine(agentId);
            } catch (Exception e) {
                log.error("Agent {} 离线处理失败: {}", agentId, e.getMessage());
            }
        }
        // 清理 sessionMap
        sessionMap.remove(sessionId);
    }

    public WebSocketSession getSession(String sessionId) {
        return sessionMap.get(sessionId);
    }

    public void registerAgentSession(String agentId, WebSocketSession session) {
        agentSessionMap.put(agentId, session);
        sessionAgentMap.put(session.getId(), agentId);
    }

    public WebSocketSession getAgentSession(String agentId) {
        WebSocketSession session = agentSessionMap.get(agentId);
        if (session != null && session.isOpen()) {
            return session;
        }
        if (session != null) {
            agentSessionMap.remove(agentId);
        }
        return null;
    }

    public String getAgentId(String sessionId) {
        return sessionAgentMap.get(sessionId);
    }

    public CopyOnWriteArraySet<String> getOnlineAgents() {
        return new CopyOnWriteArraySet<>(agentSessionMap.keySet());
    }

    public boolean isAgentOnline(String agentId) {
        WebSocketSession session = agentSessionMap.get(agentId);
        return session != null && session.isOpen();
    }

    public boolean sendMessage(WebSocketSession session, AgentMessage message) {
        try {
            if (session.isOpen()) {
                String json = OBJECT_MAPPER.writeValueAsString(message);
                session.sendMessage(new TextMessage(json));
                log.info("session:{}, send msg action:{}", session.getId(), message.getAction());
                return true;
            }
        } catch (IOException e) {
            log.error("session:{}, send fail: io error", session.getId(), e);
            return false;
        } catch (Exception e) {
            log.error("session:{}, send error", session.getId(), e);
            return false;
        }
        log.error("session:{}, send fail: session not open", session.getId());
        return false;
    }
}

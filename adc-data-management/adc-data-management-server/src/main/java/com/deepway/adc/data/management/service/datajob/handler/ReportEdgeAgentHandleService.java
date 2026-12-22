package com.deepway.adc.data.management.service.datajob.handler;

import com.deepway.adc.data.management.service.datajob.constant.BizConstant;
import com.deepway.adc.data.management.service.datajob.entity.EdgeAgentDO;
import com.deepway.adc.data.management.service.datajob.enums.ActionType;
import com.deepway.adc.data.management.service.datajob.model.AgentPayloadMessage;
import com.deepway.adc.data.management.service.datajob.model.payload.AckPayload;
import com.deepway.adc.data.management.service.datajob.model.payload.ReportAgentSignInPayload;
import com.deepway.adc.data.management.service.datajob.repository.DataRawIndexRepository;
import com.deepway.adc.data.management.service.datajob.repository.EdgeAgentRepository;
import com.deepway.adc.data.management.service.datajob.websocket.AgentSessionManager;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.web.socket.WebSocketSession;

import jakarta.annotation.Resource;
import java.net.InetAddress;
import java.util.Date;

/**
 * Agent 注册签到处理器
 * 1. 绑定 WebSocket session 到本地内存
 * 2. 查询/创建 EdgeAgent 记录并更新在线状态
 * 3. 持久化到数据库（容许失败）
 */
@Service
@Slf4j
public class ReportEdgeAgentHandleService extends AbstractMessageHandler<ReportAgentSignInPayload, AckPayload> {

    @Resource
    private AgentSessionManager agentSessionManagerLocal;

    @Resource
    private EdgeAgentRepository edgeAgentRepository;

    @Resource
    private DataRawIndexRepository dataRawIndexRepository;

    @Override
    public AgentPayloadMessage<AckPayload> doHandle(AgentPayloadMessage<ReportAgentSignInPayload> message) {
        log.info("agent建立连接:{}", message);
        ReportAgentSignInPayload payload = message.getPayloadObj();

        // 1. 获取 session
        WebSocketSession session = agentSessionManager.getSession(message.getSessionId());

        // 2. 先绑定 session 到本地内存（快速响应）
        if (session != null) {
            agentSessionManager.registerAgentSession(payload.getAgentID(), session);
        }

        // 3. 查询或创建 EdgeAgent 记录
        EdgeAgentDO agent = edgeAgentRepository.getByAgentId(payload.getAgentID());
        if (agent == null) {
            agent = EdgeAgentDO.builder()
                    .agentId(payload.getAgentID())
                    .agentName(payload.getAgentName())
                    .build();
        }

        // 4. 更新在线状态、连接信息
        agent.setStatus(BizConstant.EdgeAgent.STATUS_ONLINE);
        agent.setLastActiveTime(new Date());
        agent.setConnNode(getLocalIp());
        if (session != null) {
            agent.setSessionId(session.getId());
        }

        // 5. 保存到数据库，容许失败（不影响内存注册，Agent 可正常通信）
        try {
            edgeAgentRepository.addOrUpdate(agent);
        } catch (Exception e) {
            log.error("Agent {} 签到保存数据库失败: {}", payload.getAgentID(), e.getMessage());
        }

        log.info("Agent {} signed in successfully", payload.getAgentID());
        return AgentPayloadMessage.successAckResponse(message);
    }

    /**
     * Agent 离线处理：更新状态 + 将 EDGE 类型原始数据标记离线
     */
    public void offLine(String agentId) {
        EdgeAgentDO agent = edgeAgentRepository.getByAgentId(agentId);
        if (agent != null) {
            edgeAgentRepository.updateStatus(agent.getId(), BizConstant.EdgeAgent.STATUS_OFFLINE);
            dataRawIndexRepository.agentDataRawIndexOffline(agentId);
        }
    }

    private String getLocalIp() {
        try {
            return InetAddress.getLocalHost().getHostAddress();
        } catch (Exception e) {
            return "unknown";
        }
    }

    @Override
    public String getAction() {
        return ActionType.AGENT_SIGN_IN.getValue();
    }

    @Override
    public Class<ReportAgentSignInPayload> getPayloadClass() {
        return ReportAgentSignInPayload.class;
    }

    @Override
    public boolean needAgentLogin() {
        return false;
    }
}

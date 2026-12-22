package com.deepway.adc.data.management.service.datajob.handler;

import com.deepway.adc.data.management.service.datajob.model.AgentMessage;
import com.deepway.adc.data.management.service.datajob.model.AgentPayloadMessage;
import com.deepway.adc.data.management.service.datajob.model.payload.Payload;
import com.deepway.adc.data.management.service.datajob.websocket.AgentSessionManager;
import com.fasterxml.jackson.databind.DeserializationFeature;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import jakarta.annotation.Resource;
import java.text.SimpleDateFormat;

/**
 * 消息处理器抽象基类
 */
public abstract class AbstractMessageHandler<REQ extends Payload, RESP extends Payload> implements MessageHandler<REQ, RESP> {

    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper()
            .registerModule(new JavaTimeModule())
            .setDateFormat(new SimpleDateFormat("yyyy-MM-dd HH:mm:ss"))
            .configure(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES, false);

    @Resource
    protected AgentSessionManager agentSessionManager;

    @Override
    public AgentMessage handle(AgentMessage message) {
        AgentPayloadMessage<REQ> reqAgentPayloadMessage = this.convertPayloadMessage(message);
        AgentPayloadMessage<RESP> resAgentPayloadMessage = this.doHandle(reqAgentPayloadMessage);
        if (resAgentPayloadMessage == null) {
            return null;
        }
        resAgentPayloadMessage.setPayload(resAgentPayloadMessage.getPayloadObj());
        return resAgentPayloadMessage;
    }

    @Override
    public AgentPayloadMessage<REQ> convertPayloadMessage(AgentMessage agentMessage) {
        AgentPayloadMessage<REQ> payloadMessage = agentMessage.toAgentPayloadMessage();
        REQ payload = OBJECT_MAPPER.convertValue(agentMessage.getPayload(), this.getPayloadClass());
        payloadMessage.setPayloadObj(payload);
        return payloadMessage;
    }
}

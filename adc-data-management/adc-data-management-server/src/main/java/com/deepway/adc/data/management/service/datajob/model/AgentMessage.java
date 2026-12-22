package com.deepway.adc.data.management.service.datajob.model;

import com.deepway.adc.data.management.service.datajob.enums.ErrorCode;
import com.deepway.adc.data.management.service.datajob.enums.MsgType;
import com.deepway.adc.data.management.service.datajob.model.payload.AckPayload;
import com.fasterxml.jackson.annotation.JsonIgnore;
import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.Date;

/**
 * WebSocket 消息协议公共模型
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class AgentMessage {

    @JsonIgnore
    private String sessionId;

    @JsonProperty("agentId")
    private String agentId;

    @JsonProperty("msgType")
    private String msgType;

    @JsonProperty("action")
    private String action;

    @JsonProperty("timestamp")
    private Long timestamp;

    @JsonProperty("requestId")
    private String requestId;

    @JsonProperty("payload")
    private Object payload;

    public <T> AgentPayloadMessage<T> toAgentPayloadMessage() {
        AgentPayloadMessage<T> agentPayloadMessage = new AgentPayloadMessage<>();
        agentPayloadMessage.setSessionId(this.sessionId);
        agentPayloadMessage.setAgentId(this.agentId);
        agentPayloadMessage.setMsgType(this.msgType);
        agentPayloadMessage.setAction(this.action);
        agentPayloadMessage.setTimestamp(this.timestamp);
        agentPayloadMessage.setRequestId(this.requestId);
        agentPayloadMessage.setPayload(this.payload);
        return agentPayloadMessage;
    }

    public static AgentMessage errorAckResponse(AgentMessage reqMess, ErrorCode errorCode) {
        return errorAckResponse(reqMess, errorCode, errorCode.getDesc());
    }

    public static AgentMessage errorAckResponse(AgentMessage reqMess, ErrorCode errorCode, String codeMsg) {
        AgentMessage response = new AgentMessage();
        response.setMsgType(MsgType.ACK.getValue());
        if (reqMess != null) {
            response.setAction(reqMess.getAction());
            response.setRequestId(reqMess.getRequestId());
            response.setTimestamp(new Date().getTime());
        }
        response.setPayload(AckPayload.error(errorCode.getCode(), codeMsg));
        return response;
    }

    public static AgentMessage successAckResponse(AgentMessage reqMess) {
        AgentMessage response = new AgentMessage();
        response.setMsgType(MsgType.ACK.getValue());
        if (reqMess != null) {
            response.setAction(reqMess.getAction());
            response.setRequestId(reqMess.getRequestId());
            response.setTimestamp(new Date().getTime());
        }
        response.setPayload(AckPayload.success());
        return response;
    }
}
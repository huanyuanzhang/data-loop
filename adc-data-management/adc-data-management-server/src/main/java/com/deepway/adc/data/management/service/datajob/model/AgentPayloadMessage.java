package com.deepway.adc.data.management.service.datajob.model;

import com.deepway.adc.data.management.service.datajob.enums.MsgType;
import com.deepway.adc.data.management.service.datajob.model.payload.AckPayload;
import com.fasterxml.jackson.annotation.JsonIgnore;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.util.Date;
import java.util.UUID;

/**
 * Agent Payload 消息
 */
@EqualsAndHashCode(callSuper = true)
@Data
public class AgentPayloadMessage<T> extends AgentMessage {

    @JsonIgnore
    private T payloadObj;

    public static AgentPayloadMessage<AckPayload> successAckResponse(AgentMessage reqMess) {
        AgentPayloadMessage<AckPayload> response = new AgentPayloadMessage<>();
        response.setMsgType(MsgType.ACK.getValue());
        if (reqMess != null) {
            response.setAction(reqMess.getAction());
            response.setRequestId(reqMess.getRequestId());
            response.setTimestamp(new Date().getTime());
        }
        response.setPayloadObj(AckPayload.success());
        return response;
    }

    public static <T> AgentPayloadMessage<T> commSend(String action, T obj) {
        AgentPayloadMessage<T> send = new AgentPayloadMessage<>();
        send.setMsgType(MsgType.COMMAND.getValue());
        send.setAction(action);
        send.setRequestId(UUID.randomUUID().toString().replace("-", ""));
        send.setTimestamp(new Date().getTime());
        send.setPayload(obj);
        return send;
    }
}
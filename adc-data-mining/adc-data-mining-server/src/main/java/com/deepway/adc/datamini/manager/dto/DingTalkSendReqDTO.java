package com.deepway.adc.datamini.manager.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.Data;

import java.io.Serializable;
import java.util.Map;

/**
 * 钉钉发送工作通知请求。
 */
@Data
public class DingTalkSendReqDTO implements Serializable {

    @JsonProperty("agent_id")
    private Long agentId;

    @JsonProperty("userid_list")
    private String useridList;

    @JsonProperty("to_all_user")
    private Boolean toAllUser;

    /**
     * 消息体，当前固定 markdown 类型：{"msgtype":"markdown","markdown":{"title":"...","text":"..."}}
     */
    private Map<String, Object> msg;

}

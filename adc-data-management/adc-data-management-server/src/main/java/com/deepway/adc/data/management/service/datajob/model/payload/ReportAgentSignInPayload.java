package com.deepway.adc.data.management.service.datajob.model.payload;

import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * Agent 注册 payload
 */
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Data
public class ReportAgentSignInPayload implements Payload {

    /**
     * Agent 唯一ID (mac)
     */
    @JsonProperty("agentID")
    private String agentID;

    /**
     * Agent 名称
     */
    @JsonProperty("agentName")
    private String agentName;
}

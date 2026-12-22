package com.deepway.adc.data.management.framework.pingcode.core;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.Data;

import java.io.Serializable;

/**
 * PingCode 工作项流转历史响应。
 */
@Data
public class TransitionHistoryResp implements Serializable {

    private String id;

    @JsonProperty("from_state")
    private State fromState;

    @JsonProperty("to_state")
    private State toState;

    @JsonProperty("created_by")
    private User createdBy;

    @JsonProperty("created_at")
    private Long createdAt;

    @Data
    public static class State implements Serializable {
        private String id;
        private String name;
        private String type;
    }

    @Data
    public static class User implements Serializable {
        private String id;
        private String name;
        @JsonAlias("display_name")
        private String displayName;
    }
}

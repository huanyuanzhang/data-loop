package com.deepway.adc.data.collection.framework.pingcode.core;

import com.fasterxml.jackson.annotation.JsonAlias;
import lombok.Data;

import java.io.Serializable;

/**
 * PingCode 工作项流转历史响应。
 */
@Data
public class TransitionHistoryResp implements Serializable {

    private String id;
    private State fromState;
    private State toState;
    private User createdBy;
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

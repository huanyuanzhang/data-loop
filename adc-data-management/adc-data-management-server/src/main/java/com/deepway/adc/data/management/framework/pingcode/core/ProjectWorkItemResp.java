package com.deepway.adc.data.management.framework.pingcode.core;

import com.fasterxml.jackson.annotation.JsonAlias;
import lombok.Data;

import java.io.Serializable;
import java.util.Map;

/**
 * PingCode 工作项详情响应。
 */
@Data
public class ProjectWorkItemResp implements Serializable {

    private String id;
    private String url;
    private String title;
    private String description;
    private String identifier;
    private Project project;
    private State state;
    private Assignee assignee;
    private Map<String, Object> properties;

    @Data
    public static class Project implements Serializable {
        private String id;
        private String url;
        private String name;
    }

    @Data
    public static class State implements Serializable {
        private String id;
        private String url;
        private String name;
        private String type;
    }

    @Data
    public static class Assignee implements Serializable {
        private String id;
        private String url;
        private String name;
        @JsonAlias("display_name")
        private String displayName;
    }
}

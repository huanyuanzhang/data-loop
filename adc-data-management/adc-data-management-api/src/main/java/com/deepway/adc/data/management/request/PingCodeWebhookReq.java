package com.deepway.adc.data.management.request;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.Data;

import java.io.Serializable;
import java.util.List;
import java.util.Map;

/**
 * PingCode webhook 请求体
 */
@Data
@JsonIgnoreProperties(ignoreUnknown = true)
public class PingCodeWebhookReq implements Serializable {

    private String id;

    private String url;

    private Project project;

    private String identifier;

    private String title;

    private String type;

    private Object description;

    private State state;

    private Map<String, Object> properties;

    private List<String> tags;

    @JsonProperty("created_at")
    private Long createdAt;

    @JsonProperty("created_by")
    private User createdBy;

    @JsonProperty("updated_at")
    private Long updatedAt;

    @JsonProperty("updated_by")
    private User updatedBy;

    @Data
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class Project implements Serializable {
        private String id;
        private String name;
        private String type;
        private String identifier;
    }

    @Data
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class State implements Serializable {
        private String id;
        private String name;
        private String type;
        private String color;
    }

    @Data
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class User implements Serializable {
        private String id;
        private String name;
        @JsonProperty("display_name")
        private String displayName;
    }
}

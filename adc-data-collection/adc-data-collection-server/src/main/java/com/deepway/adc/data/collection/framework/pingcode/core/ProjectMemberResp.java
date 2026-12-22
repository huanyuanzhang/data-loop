package com.deepway.adc.data.collection.framework.pingcode.core;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.Data;

import java.io.Serializable;

/**
 * PingCode 项目成员响应。
 * <p>
 * 对应 /v1/project/projects/{project_id}/members，用于构建 display_name -> user id 反向映射。
 */
@Data
@JsonIgnoreProperties(ignoreUnknown = true)
public class ProjectMemberResp implements Serializable {

    @JsonProperty("id")
    private String id;

    @JsonProperty("user")
    private User user;

    @Data
    @JsonIgnoreProperties(ignoreUnknown = true)
    public static class User implements Serializable {

        @JsonProperty("id")
        private String id;

        @JsonProperty("display_name")
        private String displayName;
    }
}

package com.deepway.adc.data.collection.framework.pingcode.core;

import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.Data;

import java.io.Serializable;
import java.util.List;
import java.util.Map;

/**
 * PingCode 工作项更新请求。
 */
@Data
public class WorkItemReq implements Serializable {

    private String id;

    @JsonProperty("project_id")
    private String projectId;

    @JsonProperty("type_id")
    private String typeId = "bug";

    private String title;

    private String description;

    @JsonProperty("state_id")
    private String stateId;

    @JsonProperty("assignee_id")
    private String assigneeId;

    private Map<String, Object> properties;

}

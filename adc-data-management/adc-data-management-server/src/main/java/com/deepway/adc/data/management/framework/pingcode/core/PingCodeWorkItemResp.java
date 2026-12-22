package com.deepway.adc.data.management.framework.pingcode.core;

import com.fasterxml.jackson.annotation.JsonAlias;
import lombok.Data;

import java.util.List;
import java.util.Map;

/**
 * PingCode 工作项详情
 */
@Data
public class PingCodeWorkItemResp {

    private String id;
    private String url;
    private String title;
    private String description;
    private String identifier;
    private String type;

    private ProjectRef project;
    private StateRef state;

    @JsonAlias("assignee")
    private AssigneeRef assignee;

    @JsonAlias("parent_id")
    private String parentId;

    @JsonAlias("story_points")
    private Integer storyPoints;

    @JsonAlias("estimated_workload")
    private Double estimatedWorkload;

    @JsonAlias("remaining_workload")
    private Double remainingWorkload;

    @JsonAlias("start_at")
    private Long startAt;

    @JsonAlias("end_at")
    private Long endAt;

    @JsonAlias("completed_at")
    private Long completedAt;

    @JsonAlias("created_at")
    private Long createdAt;

    @JsonAlias("created_by")
    private UserRef createdBy;

    @JsonAlias("updated_at")
    private Long updatedAt;

    @JsonAlias("updated_by")
    private UserRef updatedBy;

    @JsonAlias("is_archived")
    private Integer isArchived;

    @JsonAlias("is_deleted")
    private Integer isDeleted;

    private List<TagRef> tags;
    private List<ParticipantRef> participants;
    private Map<String, Object> properties;

    @Data
    public static class ProjectRef {
        private String id;
        private String url;
        private String name;
        private String type;
        private String identifier;

        @JsonAlias("is_archived")
        private Integer isArchived;

        @JsonAlias("is_deleted")
        private Integer isDeleted;
    }

    @Data
    public static class StateRef {
        private String id;
        private String url;
        private String name;
        private String type;
        private String color;
    }

    @Data
    public static class AssigneeRef {
        private String id;
        private String url;
        private String name;

        @JsonAlias("display_name")
        private String displayName;

        private String avatar;
    }

    @Data
    public static class UserRef {
        private String id;
        private String url;
        private String name;

        @JsonAlias("display_name")
        private String displayName;

        private String avatar;
    }

    @Data
    public static class TagRef {
        private String id;
        private String url;
        private String name;
        private String color;
    }

    @Data
    public static class ParticipantRef {
        private String id;
        private String url;
        private String type;
        private UserRef user;
    }

}

package com.deepway.adc.data.collection.mq.message.trigger;

import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;
import java.util.Map;

/**
 * 配置下发 triggers 数组元素。
 * 最外层字段与车端协议固定对齐，不直接序列化 TriggerDefDO 实体；
 * data_collection / upload_policy 内部结构不固定，直接透传 JSONB 内容。
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class TriggerConfigTriggerItem {

    @JsonProperty("trigger_id")
    private String triggerId;

    @JsonProperty("version")
    private Integer version;

    @JsonProperty("name")
    private String name;

    @JsonProperty("description")
    private String description;

    @JsonProperty("type")
    private String type;

    @JsonProperty("enabled")
    private Boolean enabled;

    @JsonProperty("priority")
    private String priority;

    @JsonProperty("conditions")
    private Map<String, Object> conditions;

    @JsonProperty("data_collection")
    private Map<String, Object> dataCollection;

    @JsonProperty("log_config")
    private Map<String, Object> logConfig;

    @JsonProperty("topic_groups")
    private List<String> topicGroups;

    @JsonProperty("upload_policy")
    private Map<String, Object> uploadPolicy;

    @JsonProperty("region")
    private Map<String, Object> region;

    @JsonProperty("schedule")
    private Map<String, Object> schedule;

    @JsonProperty("wake_up_cdcu_record")
    private Boolean wakeUpCdcuRecord = false;

}

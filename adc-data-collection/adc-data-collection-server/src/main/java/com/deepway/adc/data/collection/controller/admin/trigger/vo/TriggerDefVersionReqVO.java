package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import jakarta.validation.constraints.NotEmpty;
import lombok.Data;

import java.util.Map;

@Data
public class TriggerDefVersionReqVO {

    @NotEmpty
    private String triggerId;

    private Map<String, Object> conditions;

    private Map<String, Object> dataCollection;

    private Map<String, Object> uploadPolicy;

    private Map<String, Object> logConfig;

    private Map<String, Object> topicGroups;

    private Map<String, Object> region;

    private Map<String, Object> schedule;

    /**
     * 是否唤醒 CDCU 录音（语音上传开关）
     */
    private Boolean wakeUpCdcuRecord;

    private String comment;

}

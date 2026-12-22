package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import lombok.Data;

import java.util.Map;

@Data
public class TriggerUploadTaskReqVO {

    private String uploadPriority;

    private Map<String, Object> uploadStrategy;

    private Map<String, Object> stsMeta;

}

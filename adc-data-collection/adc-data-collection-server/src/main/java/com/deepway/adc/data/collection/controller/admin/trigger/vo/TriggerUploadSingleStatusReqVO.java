package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import jakarta.validation.constraints.NotBlank;
import lombok.Data;

@Data
public class TriggerUploadSingleStatusReqVO {

    @NotBlank
    private String taskId;

    @NotBlank
    private String eventId;

    @NotBlank
    private String filePath;

    private String ossBucket;

    private String ossKey;

    private String etag;

    private Long fileSize;

    private String status;

    private Long completedTime;

    private String errorMessage;

}

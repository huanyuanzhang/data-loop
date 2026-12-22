package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import jakarta.validation.constraints.NotBlank;
import lombok.Data;

import java.util.List;

@Data
public class TriggerUploadAllStatusReqVO {

    @NotBlank
    private String taskId;

    @NotBlank
    private String eventId;

    private String status = "completed";

    private Boolean allUploaded;

    private List<String> successFiles;

    private List<String> failedFiles;

}

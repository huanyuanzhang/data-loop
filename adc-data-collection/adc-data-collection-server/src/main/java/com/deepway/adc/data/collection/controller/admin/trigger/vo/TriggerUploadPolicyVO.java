package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

/**
 * Trigger 上传策略
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class TriggerUploadPolicyVO {

    @JsonProperty("upload_mode")
    private String uploadMode;

    @JsonProperty("allow_cellular")
    private Boolean allowCellular;

    @JsonProperty("rate_limit_kbps")
    private Integer rateLimitKbps;

    @JsonProperty("forbidden_sensor_modules")
    private List<String> forbiddenSensorModules;
}

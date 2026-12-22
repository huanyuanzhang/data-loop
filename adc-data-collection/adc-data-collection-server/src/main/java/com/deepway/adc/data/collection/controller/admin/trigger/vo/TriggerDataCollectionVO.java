package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

/**
 * Trigger 数据采集配置
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class TriggerDataCollectionVO {

    @JsonProperty("pre_record_sec")
    private Integer preRecordSec;

    @JsonProperty("post_record_sec")
    private Integer postRecordSec;

    @JsonProperty("sensor_modules")
    private List<String> sensorModules;

    private List<String> topics;

    @JsonProperty("file_format")
    private String fileFormat;

    @JsonProperty("max_file_size_mb")
    private Integer maxFileSizeMb;

    private String compression;
}

package com.deepway.adc.data.management.service.datajob.model;

import com.fasterxml.jackson.annotation.JsonFormat;
import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.NoArgsConstructor;

import java.time.LocalDate;

/**
 * 作业创建请求
 */
@NoArgsConstructor
@AllArgsConstructor
@EqualsAndHashCode
@Data
public class DataJobCreateRequest {

    /** 请求作业ID */
    @JsonProperty("reqJobId")
    private String reqJobId;

    /** 作业来源 (web/cron/event) */
    @JsonProperty("reqJobOrigin")
    private String reqJobOrigin;

    /** 作业名 */
    @JsonProperty("jobName")
    private String jobName;

    /** 作业场景类型 (1时间切片/2规则切片/3埋点切片) */
    @JsonProperty("sceneType")
    private Integer sceneType;

    /** 作业类型 */
    @JsonProperty("jobType")
    private Integer jobType;

    /** 作业参数 */
    @JsonProperty("param")
    private Object param;

    /** 源数据天 */
    @JsonProperty("rawDataDay")
    @JsonFormat(pattern = "yyyyMMdd")
    private LocalDate rawDataDay;

    /** 源数据车ID */
    @JsonProperty("rawDataCarId")
    private String rawDataCarId;

    /** 源数据车ID类型 (VIN/NAME) */
    @JsonProperty("rawDataCarType")
    private String rawDataCarType;

    @JsonProperty("rawDataPattern")
    private String rawDataPattern;

    private boolean checkReqRedo;

    private boolean reqModify;
}

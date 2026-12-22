package com.deepway.adc.data.management.service.datajob.model;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.Date;
import java.util.Map;

/**
 * 作业下发 payload
 */
@NoArgsConstructor
@AllArgsConstructor
@Data
public class JobDispatchPayload {

    private Long jobId;
    private String reqJobId;
    private String jobName;
    private Integer jobType;
    private Integer sceneType;
    private Integer status;
    private Date jobStartTime;
    private String locationType;
    private String locationAgent;
    private String location;
    private String rawDataDay;
    private String rawDataCarId;
    private String rawDataCarType;
    private String rawDataPattern;
    private Date rawStartTime;
    private Date rawEndTime;
    private Integer sceneDataStatus;
    private String sceneLocation;
    private Map<String, Object> param;
}

package com.deepway.adc.data.management.service.datajob.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;
import java.time.LocalDate;
import java.util.Date;

/**
 * 作业表 (data_job)
 */
@TableName(value = "data_job")
@AllArgsConstructor
@NoArgsConstructor
@Data
@Builder
public class DataJobDO implements Serializable {

    @TableId(type = IdType.AUTO)
    private Long id;

    /**
     * 租户编号
     */
    private Long tenantId;

    private Long reqJobRowId;
    private String reqJobId;
    private String jobName;
    private Integer sceneType;
    private Integer jobType;
    private String param;
    private LocalDate rawDataDay;
    private String rawDataCarId;
    private String rawDataCarType;
    private String rawDataPattern;
    private String locationType;
    private String locationAgent;
    private String location;
    private Date dataStartTime;
    private Date dataEndTime;
    private Date rawStartTime;
    private Date rawEndTime;
    private Integer status;
    private String causeCode;
    private String causeMsg;
    private Integer sceneDataStatus;
    private String sceneLocation;
    private String sceneParam;
    private String sceneResult;
    private Date jobStartTime;
    private Date jobEndTime;
    private Date createTime;
    private Date updateTime;
}

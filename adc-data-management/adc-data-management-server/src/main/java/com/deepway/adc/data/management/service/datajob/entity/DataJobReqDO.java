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
 * 作业请求表 (data_job_req)
 */
@TableName(value = "data_job_req")
@AllArgsConstructor
@NoArgsConstructor
@Data
@Builder
public class DataJobReqDO implements Serializable {

    @TableId(type = IdType.AUTO)
    private Long id;

    /**
     * 租户编号
     */
    private Long tenantId;

    private String reqJobId;
    private String reqJobOrigin;
    private String jobName;
    private Date reqJobTime;
    private Integer sceneType;
    private Integer jobType;
    private String param;
    private LocalDate rawDataDay;
    private String rawDataCarId;
    private String rawDataCarType;
    private String rawDataPattern;
    private Integer status;
    private String causeCode;
    private String causeMsg;
    private Integer jobVersion;
    private Integer jobCount;
    private Integer noticeStatus;
    private Date createTime;
    private Date updateTime;

    /**
     * 最近一次 watch_dispatch 轮询处理时间，
     * 用于兜底任务判断 MQ 延迟消息是否丢失，与 updateTime 解耦。
     */
    private Date lastDispatchTime;
}

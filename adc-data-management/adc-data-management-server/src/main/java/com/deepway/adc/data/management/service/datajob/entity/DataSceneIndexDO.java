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
 * 场景数据文件位置索引表 (data_scene_index)
 */
@TableName(value = "data_scene_index")
@AllArgsConstructor
@NoArgsConstructor
@Data
@Builder
public class DataSceneIndexDO implements Serializable {

    @TableId(type = IdType.AUTO)
    private Long id;

    /**
     * 租户编号
     */
    private Long tenantId;

    /**
     * 车标识
     */
    private String carId;

    /**
     * 车标识类型
     */
    private String carIdType;

    /**
     * 所在日
     */
    private LocalDate dataDay;

    /**
     * 原始数据开始时间
     */
    private Date rawStartTime;

    /**
     * 原始数据结束时间
     */
    private Date rawEndTime;

    /**
     * 数据类型 (cloud、agent)
     */
    private String locationType;

    /**
     * agentId
     */
    private String locationAgent;

    /**
     * 数据位置
     */
    private String location;

    /**
     * 数据段需求ID
     */
    private String sceneReqId;

    /**
     * 数据段名
     */
    private String sceneName;

    /**
     * 数据段启始时间戳
     */
    private Date dataStartTime;

    /**
     * 数据段结束时间戳
     */
    private Date dataEndTime;

    /**
     * 文件名
     */
    private String dataName;

    /**
     * 文件扩展
     */
    private String dataExt;

    /**
     * 文件摘要
     */
    private String dataMd5;

    /**
     * 文件大小
     */
    private Long dataSize;

    /**
     * 数据类型 (CAN、VIDEO、BAG、VOICE)
     */
    private String dataType;

    /**
     * 状态 (0:已生成 1:可下载)
     */
    private Integer status;

    /**
     * OSS url
     */
    private String dataOssUrl;

    /**
     * OSS key
     */
    private String dataOssKey;

    /**
     * 请求作业行ID
     */
    private Long reqJobRowId;

    /**
     * 请求作业ID
     */
    private String reqJobId;

    /**
     * 来源作业ID
     */
    private Long jobId;

    /**
     * 来源作业类型
     */
    private Integer jobType;

    /**
     * 来源场景大类
     */
    private Integer sceneType;

    /**
     * 创建时间
     */
    private Date createTime;

    /**
     * 更新时间
     */
    private Date updateTime;
}

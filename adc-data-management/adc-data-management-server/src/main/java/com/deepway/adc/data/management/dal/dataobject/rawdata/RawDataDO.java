package com.deepway.adc.data.management.dal.dataobject.rawdata;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.KeySequence;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.data.management.framework.mybatis.core.NormalizeStoragePath;
import com.deepway.adc.framework.tenant.core.db.TenantBaseDO;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.time.LocalDateTime;

/**
 * 原始数据 DO
 */
@TableName(value = "dm_raw_data", autoResultMap = true)
@KeySequence("dm_raw_data_seq") // 用于 Oracle、PostgreSQL、Kingbase、DB2、H2 数据库的主键自增。如果是 MySQL 等数据库，可不写。
@Data
@EqualsAndHashCode(callSuper = true)
public class RawDataDO extends TenantBaseDO {

    /**
     * 主键ID
     */
    @TableId(type = IdType.AUTO)
    private Long id;

    /**
     * 原始数据编号，唯一标识
     */
    private String rawDataNo;

    /**
     * 录制名称
     */
    private String recordingName;

    /**
     * 设备类型：master/slave
     */
    private String device;

    /**
     * 关联采集记录ID
     */
    private Long collectRecordId;

    /**
     * 采集日期，格式yyyyMMdd
     */
    private String collectDate;

    /**
     * 录制开始时间
     */
    private LocalDateTime startTime;

    /**
     * 录制结束时间
     */
    private LocalDateTime endTime;

    /**
     * 录制时长，单位秒
     */
    private Integer durationSec;

    /**
     * bag文件数量
     */
    private Integer fileCount;

    /**
     * 总文件大小，单位字节
     */
    private Long totalSize;

    /**
     * 数据存储目录路径
     */
    @NormalizeStoragePath
    private String storagePath;

    /**
     * 元数据yaml文件路径
     */
    @NormalizeStoragePath
    private String metadataPath;

    /**
     * 上传状态：pending/uploading/success/failed
     */
    private String uploadStatus;

    /**
     * 上传开始时间
     */
    private LocalDateTime uploadStartTime;

    /**
     * 上传结束时间
     */
    private LocalDateTime uploadEndTime;

    /**
     * 完整元数据JSON内容
     */
    private String metadataJson;

    /**
     * 录制开始时间戳，纳秒级
     */
    private Long startTimestampNs;

    /**
     * 录制结束时间戳，纳秒级
     */
    private Long endTimestampNs;

    /**
     * 数据状态：uploaded/parsed/uploaded_to_bos等
     */
    private String status;

    /**
     * 流水线失败原因（成功时置空）
     */
    private String errorMessage;

    /**
     * 数据来源：collect/test
     */
    private String dataSource;

    /**
     * 车辆ID/VIN
     */
    private String vehicleId;

    /**
     * 数据类型：bag/ebag
     */
    private String dataType;

    /**
     * 配对的从端原始数据ID列表，逗号分隔（如 "123,456"）
     */
    private String pairedRawDataIds;

    /**
     * 配对是否完成：slave 合并时间范围是否完全覆盖 master 录制时间
     */
    private Boolean pairComplete;

}

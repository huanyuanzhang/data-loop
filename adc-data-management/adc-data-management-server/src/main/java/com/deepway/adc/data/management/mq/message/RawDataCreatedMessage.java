package com.deepway.adc.data.management.mq.message;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * 原始数据创建完成 MQ 消息
 */
@Data
public class RawDataCreatedMessage {

    private Long rawDataId;

    private String rawDataNo;

    private String recordingName;

    private String device;

    private Long collectRecordId;

    private String collectDate;

    private String storagePath;

    private String metadataPath;

    private Integer fileCount;

    private Long totalSize;

    private String uploadStatus;

    private LocalDateTime uploadStartTime;

    private LocalDateTime uploadEndTime;

    private String metadataJson;

    private Long startTimestampNs;

    private Long endTimestampNs;

    private Long startTime;

    private Long endTime;

    private Integer durationSec;

    private String status;

    /**
     * 数据来源：collect/test
     */
    private String dataSource;

    private Long tenantId;

    private String creator;

    private LocalDateTime createTime;

    private String updater;

    private LocalDateTime updateTime;

}

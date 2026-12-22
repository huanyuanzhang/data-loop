package com.deepway.adc.data.management.mq.message;

import lombok.Data;

/**
 * 切片数据创建完成 MQ 消息
 */
@Data
public class SliceDataCreatedMessage {

    private String sliceDataNo;

    private String sliceJobId;

    private String filePath;

    private String fileName;

    private String fileType;

    private String dataType;

    private String vehicleId;

    private String collectDate;

    private Long sliceDataId;

    private Long size;

    private String moduleName;

    private String agentName;

    private Long startTime;

    private Long endTime;

    private Integer durationSec;

    private Integer sliceTotalTime;

    private Long fileSize;

    private String unzipPath;

    private Long unzipSize;

    private String sliceJobJson;

    private String metadataJson;

    private String status;

    private String qcStatus;

    private String qcReportPath;

    private String pingCodeId;

    private String pingCodeNo;

    private String pingCodeTitle;

    private Long pingCodeIssueTime;

}

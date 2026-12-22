package com.deepway.adc.data.management.mq.message;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * 可视化数据创建完成 MQ 消息
 */
@Data
public class VizDataCreatedMessage {

    private Long vizDataId;

    private String vizNo;

    private String type;

    private String sourceType;

    private String sourceId;

    private String vizFormat;

    private String vizDataPath;

    private String vizDataVersion;

    private Long fileSize;

    private String convertTool;

    private String convertConfig;

    private String convertStatus;

    private LocalDateTime convertStartTime;

    private LocalDateTime convertEndTime;

    private Long pipelineInstanceId;

    private Long pipelineTaskId;

}

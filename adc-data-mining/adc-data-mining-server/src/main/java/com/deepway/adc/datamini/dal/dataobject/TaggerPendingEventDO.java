package com.deepway.adc.datamini.dal.dataobject;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * 本地未完成消费事件：用于等待 run 关联或 clip 落库，原始消息持久化后才允许 MQ ACK。
 */
@Data
public class TaggerPendingEventDO {

    private Long id;
    private String eventType;
    private String status;
    private String topic;
    private String tag;
    private String consumerGroup;
    private String messageId;
    private String payload;
    private String pipelineId;
    private String pipelineRunId;
    private String clipNo;
    private Integer retryCount;
    private String lastError;
    private LocalDateTime firstReceivedAt;
    private LocalDateTime nextRetryAt;
    private LocalDateTime leaseUntil;
    private LocalDateTime completedAt;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}

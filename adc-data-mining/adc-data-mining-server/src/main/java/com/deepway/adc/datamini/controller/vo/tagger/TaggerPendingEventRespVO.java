package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * 待处理事件响应（替代 TaggerPendingEventDO 对外透出，用于隔离事件研判与授权重放）
 */
@Data
@Schema(description = "待处理事件响应（隔离与重放）")
public class TaggerPendingEventRespVO {

    @Schema(description = "事件自增主键", example = "1")
    private Long id;

    @Schema(description = "事件类型：PIPELINE_CALLBACK / CLIP_CREATED", example = "PIPELINE_CALLBACK")
    private String eventType;

    @Schema(description = "状态：WAITING / PROCESSING / DONE / QUARANTINED", example = "QUARANTINED")
    private String status;

    @Schema(description = "来源 Topic")
    private String topic;

    @Schema(description = "来源 RocketMQ Tag", example = "pipeline-callback")
    private String tag;

    @Schema(description = "消费组")
    private String consumerGroup;

    @Schema(description = "消息 ID（幂等键组成）")
    private String messageId;

    @Schema(description = "原始消息载荷 JSON")
    private String payload;

    @Schema(description = "流水线 ID")
    private String pipelineId;

    @Schema(description = "平台 run 实例 ID")
    private String pipelineRunId;

    @Schema(description = "clip 业务编号")
    private String clipNo;

    @Schema(description = "已重试次数")
    private Integer retryCount;

    @Schema(description = "最近一次失败/隔离原因")
    private String lastError;

    @Schema(description = "首次收到时间（等待窗口起点）")
    private LocalDateTime firstReceivedAt;

    @Schema(description = "下次重试时间")
    private LocalDateTime nextRetryAt;

    @Schema(description = "创建时间")
    private LocalDateTime createdAt;

    @Schema(description = "更新时间")
    private LocalDateTime updatedAt;
}

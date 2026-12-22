package com.deepway.adc.data.management.controller.admin.dataset.sync.vo;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * 跨云同步任务 Response VO
 */
@Data
public class DatasetSyncTaskRespVO {

    private Long id;

    private String taskNo;

    private Long replicaId;

    private Long datasetId;

    private Long versionId;

    private String targetRegion;

    private String datasetUri;

    private String pipelineInstanceCode;

    private Integer attempt;

    private String status;

    private Long totalClipCount;

    private Long skippedCount;

    private Long pendingCount;

    private Long succeededCount;

    private Long failedCount;

    private Long cancelledCount;

    private String errorMessage;

    private LocalDateTime startTime;

    private LocalDateTime finishTime;

    private LocalDateTime createTime;

    private String creator;

    /**
     * 创建人昵称（creator 存登录用户 ID，按 ID 反查昵称）
     */
    private String creatorName;

    /**
     * layout 示例（取首条明细的源/目标地址，进度抽屉折叠块展示）
     */
    private String sampleSourceUri;

    private String sampleTargetUri;
}

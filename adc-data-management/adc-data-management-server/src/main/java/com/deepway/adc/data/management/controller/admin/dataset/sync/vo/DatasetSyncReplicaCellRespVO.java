package com.deepway.adc.data.management.controller.admin.dataset.sync.vo;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * 跨云同步目标单元格 Response VO（副本矩阵）
 */
@Data
public class DatasetSyncReplicaCellRespVO {

    /**
     * 副本状态：AVAILABLE / NOT_AVAILABLE / null（无副本行=未同步）
     */
    private String replicaStatus;

    private LocalDateTime lastSyncTime;

    private Long lastSuccessTaskId;

    /**
     * 活动任务（SCANNING/COPYING）id，非空时前端按钮显示「查看同步」
     */
    private Long activeTaskId;

    private String activeTaskNo;
}

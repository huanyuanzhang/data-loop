package com.deepway.adc.data.management.controller.admin.dataset.sync.vo;

import lombok.Data;

import java.util.Map;

/**
 * 跨云同步副本矩阵版本行 Response VO
 */
@Data
public class DatasetSyncReplicaVersionRowRespVO {

    private Long versionId;

    private String versionNo;

    /**
     * 版本状态：BUILDING / RELEASED / DEPRECATED
     */
    private String versionStatus;

    private Integer itemCount;

    /**
     * key = targetRegion，value = 该目标单元格；未同步目标无副本行时 cell 为 null 或 replicaStatus 为空
     */
    private Map<String, DatasetSyncReplicaCellRespVO> cells;
}

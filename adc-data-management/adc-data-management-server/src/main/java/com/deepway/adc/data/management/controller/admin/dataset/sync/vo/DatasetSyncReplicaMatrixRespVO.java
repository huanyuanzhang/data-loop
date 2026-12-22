package com.deepway.adc.data.management.controller.admin.dataset.sync.vo;

import lombok.Data;

import java.util.List;

/**
 * 跨云同步副本矩阵 Response VO（数据集副本 tab）
 */
@Data
public class DatasetSyncReplicaMatrixRespVO {

    private List<DatasetSyncReplicaVersionRowRespVO> versions;
}

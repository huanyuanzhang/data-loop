package com.deepway.adc.data.management.controller.admin.dataset.sync.vo;

import lombok.Data;

/**
 * 跨云同步任务 Clip 明细 Response VO
 */
@Data
public class DatasetSyncTaskClipRespVO {

    private Long id;

    private String clipNo;

    private String status;

    private String errorMessage;

    private Long totalBytes;
}

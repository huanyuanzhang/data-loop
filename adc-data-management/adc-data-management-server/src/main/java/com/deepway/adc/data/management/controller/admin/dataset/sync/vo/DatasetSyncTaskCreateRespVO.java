package com.deepway.adc.data.management.controller.admin.dataset.sync.vo;

import lombok.Data;

/**
 * 创建跨云同步任务 Response VO
 */
@Data
public class DatasetSyncTaskCreateRespVO {

    private Long taskId;

    private String taskNo;

    /**
     * true=命中幂等/快速路径返回已有任务；false=本次新建
     */
    private Boolean existed;
}

package com.deepway.adc.data.management.controller.admin.dataset.sync.vo;

import com.deepway.adc.framework.common.pojo.PageParam;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 跨云同步任务分页 Request VO
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class DatasetSyncTaskPageReqVO extends PageParam {

    private Long datasetId;

    private Long versionId;

    private String targetRegion;

    private String status;
}

package com.deepway.adc.data.management.controller.admin.dataset.sync.vo;

import com.deepway.adc.framework.common.pojo.PageParam;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 跨云同步任务 Clip 明细分页 Request VO
 */
@Data
@EqualsAndHashCode(callSuper = true)
public class DatasetSyncTaskClipPageReqVO extends PageParam {

    /**
     * 明细状态筛选：SKIPPED / PENDING / SUCCEEDED / FAILED / CANCELLED；空=全部
     */
    private String status;
}

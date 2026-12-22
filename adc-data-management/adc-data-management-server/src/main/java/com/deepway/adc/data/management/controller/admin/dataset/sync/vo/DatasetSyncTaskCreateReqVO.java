package com.deepway.adc.data.management.controller.admin.dataset.sync.vo;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

/**
 * 创建跨云同步任务 Request VO
 */
@Data
public class DatasetSyncTaskCreateReqVO {

    @NotNull(message = "版本ID不能为空")
    private Long versionId;

    /**
     * 同步目标：ALIYUN_OSS / CHANGXING_SEAWEEDFS
     */
    @NotBlank(message = "同步目标不能为空")
    private String targetRegion;
}

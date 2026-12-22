package com.deepway.adc.data.management.controller.admin.dataset.sync.vo;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

import java.util.List;

/**
 * 内部·未同步 Clip 清单判定 Request VO（Pipeline 节点一调用，@PermitAll + @TenantIgnore）
 */
@Data
public class DatasetSyncWithoutRecordReqVO {

    @NotNull(message = "租户ID不能为空")
    private Long tenantId;

    @NotBlank(message = "数据集编号不能为空")
    private String datasetNo;

    @NotBlank(message = "版本编号不能为空")
    private String versionNo;

    @NotBlank(message = "同步目标不能为空")
    private String targetRegion;

    /**
     * 必传判定清单（≤5000，强校验非空）：只判定清单内条目是否已有同步成功记录
     */
    @Valid
    @NotEmpty(message = "clip 清单不能为空")
    private List<ClipItem> clips;

    /**
     * 游标：dm_dataset_item.id（keyset 分页，上一批最后检查到的条目 id，首页不传）
     */
    private Long cursor;

    /**
     * 页大小，默认 1000，上限 5000
     */
    private Integer limit;

    @Data
    public static class ClipItem {

        @NotBlank(message = "clip_no 不能为空")
        private String clipNo;

        private String storageUri;
    }
}

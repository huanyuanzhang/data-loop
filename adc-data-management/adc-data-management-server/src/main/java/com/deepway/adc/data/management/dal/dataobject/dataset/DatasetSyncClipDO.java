package com.deepway.adc.data.management.dal.dataobject.dataset;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.KeySequence;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.data.management.framework.mybatis.core.NormalizeStoragePath;
import com.deepway.adc.framework.tenant.core.db.TenantBaseDO;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 数据集跨云同步 Clip 明细 DO（纯进度账本，跳过判定由流水线内部完成）
 */
@TableName(value = "dm_dataset_sync_clip", autoResultMap = true)
@KeySequence("dm_dataset_sync_clip_seq")
@Data
@EqualsAndHashCode(callSuper = true)
public class DatasetSyncClipDO extends TenantBaseDO {

    @TableId(type = IdType.AUTO)
    private Long id;

    private Long taskId;

    private String targetRegion;

    /**
     * 全局唯一（= dm_dataset_item.item_no）
     */
    private String clipNo;

    /**
     * 规范化源根目录；解析失败行可空
     */
    @NormalizeStoragePath
    private String sourceUri;

    /**
     * 目标完整根目录（含存储标识+bucket+key）
     */
    @NormalizeStoragePath
    private String targetUri;

    /**
     * SKIPPED / PENDING / SUCCEEDED / FAILED / CANCELLED
     */
    private String status;

    private Integer attempt;

    /**
     * 冻结条目字节数（item_size_bytes），仅展示，不参与判定
     */
    private Long totalBytes;

    private String errorMessage;
}

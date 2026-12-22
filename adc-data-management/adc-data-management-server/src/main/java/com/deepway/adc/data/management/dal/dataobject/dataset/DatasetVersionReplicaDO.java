package com.deepway.adc.data.management.dal.dataobject.dataset;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.KeySequence;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.framework.tenant.core.db.TenantBaseDO;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.time.LocalDateTime;

/**
 * 数据集版本跨云副本 DO
 */
@TableName(value = "dm_dataset_version_replica", autoResultMap = true)
@KeySequence("dm_dataset_version_replica_seq")
@Data
@EqualsAndHashCode(callSuper = true)
public class DatasetVersionReplicaDO extends TenantBaseDO {

    @TableId(type = IdType.AUTO)
    private Long id;

    private Long versionId;

    private Long datasetId;

    /**
     * ALIYUN_OSS / CHANGXING_SEAWEEDFS
     */
    private String targetRegion;

    private String manifestChecksum;

    /**
     * endpoint/bucket 映射快照（JSONB，不含明文密钥）；配置变更导致快照不一致时副本置 NOT_AVAILABLE
     */
    private String storageConfigSnapshot;

    private String status;

    private Long lastSuccessTaskId;

    private LocalDateTime lastSyncTime;
}

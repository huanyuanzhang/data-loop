package com.deepway.adc.data.management.dal.dataobject.dataset;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.KeySequence;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.data.management.framework.mybatis.core.NormalizeStoragePath;
import com.deepway.adc.framework.tenant.core.db.TenantBaseDO;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.time.LocalDateTime;

/**
 * 数据集版本跨云同步任务 DO
 */
@TableName(value = "dm_dataset_sync_task", autoResultMap = true)
@KeySequence("dm_dataset_sync_task_seq")
@Data
@EqualsAndHashCode(callSuper = true)
public class DatasetSyncTaskDO extends TenantBaseDO {

    @TableId(type = IdType.AUTO)
    private Long id;

    /**
     * SYNC-yyyyMMdd-xxxx，仅展示
     */
    private String taskNo;

    private Long replicaId;

    private Long datasetId;

    private Long versionId;

    private String targetRegion;

    /**
     * 创建时固定的版本目录地址（items.parquet 上一级，不带文件名）
     */
    @NormalizeStoragePath
    private String datasetUri;

    private String manifestChecksum;

    /**
     * endpoint/bucket 映射快照（JSONB，不含明文密钥）
     */
    private String storageConfigSnapshot;

    private String pipelineInstanceCode;

    private Integer attempt;

    /**
     * SCANNING / COPYING / SUCCEEDED / FAILED / CANCELLED
     */
    private String status;

    /**
     * 创建时即为清单去重条目数（含解析失败行）；快速路径取标记 clip_count；空清单 0
     */
    private Long totalClipCount;

    private Long skippedCount;

    private Long pendingCount;

    private Long succeededCount;

    private Long failedCount;

    private Long cancelledCount;

    private String errorMessage;

    /**
     * 当前尝试启动时间；重试清空 finish_time
     */
    private LocalDateTime startTime;

    private LocalDateTime finishTime;
}

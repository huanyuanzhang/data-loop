package com.deepway.adc.data.management.dal.dataobject.dataset;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.KeySequence;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.framework.tenant.core.db.TenantBaseDO;
import lombok.Data;
import lombok.EqualsAndHashCode;

/**
 * 数据集 DO
 */
@TableName(value = "dm_dataset", autoResultMap = true)
@KeySequence("dm_dataset_seq")
@Data
@EqualsAndHashCode(callSuper = true)
public class DatasetDO extends TenantBaseDO {

    @TableId(type = IdType.AUTO)
    private Long id;

    /**
     * 数据集编号
     */
    private String datasetNo;

    /**
     * 数据集名称
     */
    private String name;

    /**
     * 描述
     */
    private String description;

    /**
     * 数据集类型：CLIP | SLICE_DATA
     */
    private String datasetType;

    /**
     * 使用类型：GENERAL | ANNOTATION | GT | TRAINING | EVALUATION | SIMULATION
     */
    private String usageType;

    /**
     * 来源类型：MINING | MANUAL | COLLECTION | IMPORT | DERIVED
     */
    private String sourceType;

    /**
     * 来源 ID
     */
    private String sourceRefId;

    /**
     * 任务类型
     */
    private String taskType;

    /**
     * 最新版本 ID
     */
    private Long latestVersionId;

    /**
     * 状态：ACTIVE | LOCKED | ARCHIVED
     */
    private String status;

    /**
     * 可见性：TENANT | ...
     */
    private String visibility;

    /**
     * 标签（JSONB）
     */
    private String tags;

    /**
     * 元数据（JSONB）
     */
    private String metadata;

}

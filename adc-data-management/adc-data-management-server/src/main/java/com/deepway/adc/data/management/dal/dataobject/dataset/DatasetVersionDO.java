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
 * 数据集版本 DO
 */
@TableName(value = "dm_dataset_version", autoResultMap = true)
@KeySequence("dm_dataset_version_seq")
@Data
@EqualsAndHashCode(callSuper = true)
public class DatasetVersionDO extends TenantBaseDO {

    @TableId(type = IdType.AUTO)
    private Long id;

    /**
     * 数据集 ID
     */
    private Long datasetId;

    /**
     * 版本号
     */
    private String versionNo;

    /**
     * 状态：BUILDING | RELEASED | DEPRECATED
     */
    private String status;

    /**
     * 条目数量
     */
    private Integer itemCount;

    /**
     * 总大小（字节）
     */
    private Long totalSizeBytes;

    /**
     * 清单文件 URI
     */
    @NormalizeStoragePath
    private String manifestUri;

    /**
     * 清单校验和
     */
    private String manifestChecksum;

    /**
     * 冻结时间
     */
    private LocalDateTime freezeTime;

    /**
     * 发布时间
     */
    private LocalDateTime releaseTime;

    /**
     * 描述
     */
    private String description;

    /**
     * 变更摘要（JSONB）
     */
    private String changeSummary;

    /**
     * 统计信息（JSONB）
     */
    private String statistics;

    /**
     * Pipeline 实例 ID
     */
    private Long pipelineInstanceId;

    /**
     * 元数据（JSONB）
     */
    private String metadata;

    /**
     * 挖掘轮次号（MINING 来源版本对应的数据轮次）
     */
    private String miningRound;

    /**
     * 使用类型：SIMULATION 仿真 | REPLAY 回灌（发布时指定，仿真类型触发预热）
     */
    private String useType;

    /**
     * 预热状态：PENDING | RUNNING | SUCCEEDED | PARTIAL | FAILED | CANCELLED（仿真数据集发布触发预热）
     */
    private String preheatStatus;

}

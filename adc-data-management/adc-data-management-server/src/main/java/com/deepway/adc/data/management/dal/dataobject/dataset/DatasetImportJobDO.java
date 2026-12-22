package com.deepway.adc.data.management.dal.dataobject.dataset;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.deepway.adc.framework.tenant.core.db.TenantBaseDO;
import lombok.Data;
import lombok.EqualsAndHashCode;

import java.time.LocalDateTime;

/**
 * 数据集导入任务 DO
 */
@TableName(value = "dm_dataset_import_job", autoResultMap = true)
@Data
@EqualsAndHashCode(callSuper = true)
public class DatasetImportJobDO extends TenantBaseDO {

    @TableId(type = IdType.AUTO)
    private Long id;

    /**
     * 数据集 ID
     */
    private Long datasetId;

    /**
     * 数据集版本 ID
     */
    private Long versionId;

    /**
     * 来源类型：MINING | MANUAL | COLLECTION | IMPORT | DERIVED
     */
    private String sourceType;

    /**
     * 来源 ID（如挖掘任务 ID）
     */
    private String sourceRefId;

    /**
     * 本次导入锁定的轮次号（防止分页过程中挖掘任务跑完新一轮导致数据错乱）
     */
    private String round;

    /**
     * 上一轮次号（增量同步时记录来源轮次）
     */
    private String fromRound;

    /**
     * 状态：PENDING（待执行）| QUEUED（排队中，等待前序轮次完成）| RUNNING（执行中）| SUCCESS | FAILED
     */
    private String status;

    /**
     * 总数
     */
    private Integer totalCount;

    /**
     * 已处理数量
     */
    private Integer processedCount;

    /**
     * 成功数量
     */
    private Integer successCount;

    /**
     * 失败数量
     */
    private Integer failedCount;

    /**
     * 当前页码（从 1 开始）
     */
    private Integer pageIndex;

    /**
     * 每页大小
     */
    private Integer pageSize;

    /**
     * 心跳时间（用于判定 RUNNING 任务是否僵死）
     */
    private LocalDateTime heartbeatTime;

    /**
     * 错误信息
     */
    private String errorMessage;

    /**
     * 导入完成后是否自动发布
     */
    private Boolean publish;

    /**
     * 自动发布使用类型：SIMULATION 仿真 | REPLAY 回灌（仅仿真数据集需要）
     */
    private String publishUseType;

    /**
     * 开始执行时间
     */
    private LocalDateTime startTime;

    /**
     * 结束执行时间
     */
    private LocalDateTime endTime;

}

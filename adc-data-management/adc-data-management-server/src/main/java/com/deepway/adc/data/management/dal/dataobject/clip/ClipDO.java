package com.deepway.adc.data.management.dal.dataobject.clip;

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
 * Clip 数据片段 DO
 */
@TableName(value = "dm_clip", autoResultMap = true)
@KeySequence("dm_clip_seq")
@Data
@EqualsAndHashCode(callSuper = true)
public class ClipDO extends TenantBaseDO {

    @TableId(type = IdType.AUTO)
    private Long id;

    /**
     * 业务编号：clip_{vehicle_id}_{YYYYMMDD}_{start}_{end}
     */
    private String clipNo;

    /**
     * 业务来源类型：COLLECTION | TRIGGER | PINGCODE | MANUAL | MINING
     */
    private String sourceType;

    /**
     * 业务来源 ID（PingCode ID / Trigger ID / 任务 ID）
     */
    private String sourceRefId;

    /**
     * PingCode 工作项 ID（sourceType=PINGCODE 时冗余存储，用于拼接跳转链接）
     */
    private String pingCodeId;

    /**
     * 数据来源类型：RAW_DATA | SLICE_DATA
     */
    private String cutSourceType;

    /**
     * 数据来源 ID，指向 raw_data.raw_data_no 或 slice_data.slice_data_no，多个逗号分隔
     */
    private String cutSourceId;

    /**
     * 关联 run.id
     */
    private Long runId;

    /**
     * 车辆 ID
     */
    private String vehicleId;

    /**
     * clip_path
     */
    @NormalizeStoragePath
    private String clipPath;

    /**
     * 开始时间
     */
    private LocalDateTime startTime;

    /**
     * 结束时间
     */
    private LocalDateTime endTime;

    /**
     * 开始时间戳（纳秒精度）
     */
    private Long startTimeNs;

    /**
     * 结束时间戳（纳秒精度）
     */
    private Long endTimeNs;

    /**
     * 时长（秒）
     */
    private Integer durationSec;

    /**
     * 处理状态：SEGMENTED | STANDARDIZING | STANDARDIZED | FAILED
     */
    private String processStatus;

    /**
     * 质量状态：UNKNOWN | PASS | WARNING | FAIL
     */
    private String qualityStatus;

    /**
     * 生命周期状态：ACTIVE | ARCHIVED | DEPRECATED
     */
    private String lifecycleStatus;

    /**
     * 标准化版本（由标准化 Pipeline 输出，与 standardizationFingerprint 一一对应，便于人眼辨识）
     */
    private String standardizationVersion;

    /**
     * 标准化内容指纹（由标准化 Pipeline 输出，用于数据集入集时记录 item_checksum）
     */
    private String standardizationFingerprint;

    /**
     * 元数据（JSONB）
     */
    private String metadata;

    /**
     * 标注状态（JSONB）：{"taskType": labelStatus}，labelStatus 1=标注中 2=已验收
     */
    private String labelStatus;

}

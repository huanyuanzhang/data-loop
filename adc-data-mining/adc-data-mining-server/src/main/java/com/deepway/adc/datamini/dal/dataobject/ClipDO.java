package com.deepway.adc.datamini.dal.dataobject;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.Instant;
import java.util.List;

/**
 * Clip 数据对象（PostgreSQL）
 */
@Data
public class ClipDO {

    /** 自增主键 */
    private Long id;
    /** 业务编号 clip_no */
    private String clipId;
    /** 业务编号（与 clipId 同一列） */
    private String clipNo;
    /** 业务来源 */
    private String sourceType;
    /** 关联外部业务系统 ID */
    private String sourceRefId;
    /** 数据来源类型：RAW_DATA / SLICE_DATA */
    private String cutSourceType;
    /** 数据来源 ID */
    private String cutSourceId;
    /** 所属 Run */
    private Long runId;
    /** 车辆 ID */
    private String vehicleId;
    /** Clip 开始时间 */
    private Instant startTime;
    /** Clip 结束时间 */
    private Instant endTime;
    /** 开始时间纳秒戳 */
    private Long startTimeNs;
    /** 结束时间纳秒戳 */
    private Long endTimeNs;
    /** 时长（秒） */
    private Integer durationSec;
    /** 处理状态 */
    private String processStatus;
    /** 聚合质量状态 */
    private String qualityStatus;
    /** 生命周期状态 */
    private String lifecycleStatus;
    /** Clip 创建时间 */
    private Instant createTime;

    private String clipPath;

    /**
     * 标注状态（JSONB）：{"taskType": labelStatus}，labelStatus 1=标注中 2=已验收
     */
    private String labelStatus;

    /**
     * pingCodeId（业务来源为 PINGCODE 时有值）
     */
    private String pingCodeId;

    /**
     * 产物明细列表（type + name），需要联表查询。
     * <p>
     * 同一 artifact_type 可对应多个 artifact_name，故按 (type, name) 逐对返回并去重。
     */
    private List<ClipArtifactItem> clipArtifactList;

    /**
     * 产物明细行：dm_artifact 的 artifact_type + artifact_name
     */
    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class ClipArtifactItem {
        /** 产物类型：对应 ArtifactTypeEnum 的 code */
        private String artifactType;
        /** 产物名称：同一 type 下可对应多个 name */
        private String artifactName;
    }
}

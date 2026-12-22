package com.deepway.adc.datamini.dal.dataobject;

import lombok.Data;

import java.time.LocalDateTime;

/**
 * 覆盖率快照数据对象（PostgreSQL tagger_coverage_stat，设计文档 §4.4 / §4.8，D-02）
 * <p>
 * T+1 完整快照，仅供展示，不参与在线发起判定；分子分母来自同一范围 / 配置 / 事实水位。
 * 统计单位为 (clip_no, tagger_id) 需求，缺口 G = M + S = N − C，不取当前应用 gap 数。
 */
@Data
public class TaggerCoverageStatDO {

    /** 自增主键 */
    private Long id;

    /** 唯一快照标识（数仓产出，同口径可比对） */
    private String snapshotId;

    /** 所属 Tagger ID */
    private Long taggerId;

    /** 来源类型分区（NULL = 跨来源汇总） */
    private String sourceType;

    /** clip 时间分区起点 */
    private LocalDateTime clipTimeFrom;

    /** clip 时间分区终点 */
    private LocalDateTime clipTimeTo;

    /** 快照目标版本（配置快照）；ACTIVE / scope 变化后旧快照仅作旧配置统计 */
    private String targetVersion;

    /** 应打 N：快照范围内 §3.6 去重 Requirement 数 */
    private Long requiredN;

    /** 已达成 C：N 中 achieved_version >= target_version 的数量 */
    private Long achievedC;

    /** MISSING M：N 中 achieved 为空的数量（含无 status 行） */
    private Long missingM;

    /** STALE S：N 中 achieved 非空且低于目标版本的数量 */
    private Long staleS;

    /** 统计截止时点 */
    private LocalDateTime statTime;

    /** 事实水位（一致快照标识） */
    private String factWatermark;

    /** 快照生成时间 */
    private LocalDateTime generatedAt;

    /** 发布完整性标记：仅消费已完整发布的不可变批次 */
    private Boolean completeFlag;

    private LocalDateTime createdAt;
}

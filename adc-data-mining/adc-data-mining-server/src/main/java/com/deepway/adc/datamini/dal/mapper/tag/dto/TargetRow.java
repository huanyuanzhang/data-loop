package com.deepway.adc.datamini.dal.mapper.tag.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * 标签结果明细行 — {@code infra_tag_result} 的原始行（保留 {@code target_id} 维度，可为 null）
 * <p>
 * 供目标物列表链路（{@code /clips/tagSummary/targets}，仅 {@code target_id} 非空行）按
 * {@code target_id} 分组使用，也供标签结果明细链路（{@code /clips/tagResults/by/clipNos/tagCode}，含自车行）
 * 逐行回传；与 {@link TagSegmentRow}（标签汇总链路）同源但不同形：本行保留 {@code target_id}
 * 作为分组维度，不回传 {@code hitFrames}/{@code lvl} 段哨兵。
 * 由 MyBatis 按列映射填充，允许部分列为空，故使用可变 class 而非 record
 * （record 在部分列查询下会抛 {@code ExecutorException}）。
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class TargetRow {

    /** 所属 Clip 业务编号（批量查询时由 SQL 带出；单 clip 点查为 null） */
    private String clipNo;

    /** 行的实体层级：FRAME / CLIP（表内理论上仅这两类带 target_id，不做枚举过滤以兼容潜在形态） */
    private String entityType;

    /** 目标物标识（分组键） */
    private String targetId;

    /** 标签编码 */
    private String tagCode;

    /** 标签名称（冗余列，写入方未回填时为 null） */
    private String tagName;

    /** 值类型：NUMBER / BOOL / JSON 时不展示值 */
    private String valueType;

    /** 标签值原始文本 */
    private String tagValue;

    /** 结果来源 */
    private String resultSource;

    /** 首时间（FRAME 行为精确命中帧 ts，CLIP 行为区间首，可为 null）；单位由写入方决定，消费方按量级归一化为纳秒 */
    private Long startTime;

    /** 尾时间（CLIP 行为区间尾，可为 null）；单位约定同 {@link #startTime} */
    private Long endTime;
}

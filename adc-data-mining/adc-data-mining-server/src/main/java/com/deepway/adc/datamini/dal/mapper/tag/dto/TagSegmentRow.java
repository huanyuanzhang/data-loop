package com.deepway.adc.datamini.dal.mapper.tag.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * 标签汇总段行 — {@code infra_tag_result} 单 clip 一次扫描产出的三类行
 * <p>
 * 三类行由 {@link #lvl} 区分，共用同一组列（UNION ALL 的三个分支）：
 * <ul>
 *   <li>{@code FRAME}：一个分组在 U-排名上的一个连续岛，{@code firstTs}/{@code lastTs} 为岛首尾帧 ts，
 *       {@code hitFrames} 为岛内命中帧数（自检哨兵用）；</li>
 *   <li>{@code CLIP}：clip 级标签的原始区间（已 DISTINCT 去 target 重复），区间合并在 Java 侧做；</li>
 *   <li>{@code UNIVERSE}：U 全集的单帧搭车回传（{@code firstTs == lastTs}），用于算 clip 级空洞 {@code A \ U}。</li>
 * </ul>
 * 由 MyBatis 按列映射填充，允许部分列为空，故使用可变 class 而非 record。
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class TagSegmentRow {

    /** 所属 Clip 业务编号（批量查询时由 SQL 带出；单 clip 点查为 null） */
    private String clipNo;

    /** 行类型：FRAME / CLIP / UNIVERSE */
    private String lvl;

    /** 标签编码（UNIVERSE 行为 null） */
    private String tagCode;

    /** 分组用标签值：valueless 类型（NUMBER/BOOL/JSON）已在 SQL 侧抹除为 null */
    private String gValue;

    /** 结果来源（UNIVERSE 行为 null） */
    private String resultSource;

    /** 首帧时间戳（CLIP 行为原始 start_time，UNIVERSE 行为 frame_ts，可为 null）；
     * 单位由写入方决定（毫秒或纳秒），消费方 {@code ClipTagSummaryServiceImpl} 会按量级归一化为纳秒 */
    private Long firstTs;

    /** 尾帧时间戳（CLIP 行为原始 end_time，可为 null）；单位约定同 {@link #firstTs} */
    private Long lastTs;

    /** 岛内命中帧数，仅 FRAME 行有值 */
    private Long hitFrames;
}

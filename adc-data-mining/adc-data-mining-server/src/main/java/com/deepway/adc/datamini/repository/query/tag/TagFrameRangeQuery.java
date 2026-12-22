package com.deepway.adc.datamini.repository.query.tag;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

/**
 * 帧范围聚合查询入参（COMBINE 视图 v_tag_result_retrieval）
 * <p>
 * XML 骨架承载 FROM / 时间范围 / clipNos IN / GROUP BY clip_id, target_id, result_source；
 * {@code selectColumns}（各单元 MIN/MAX(CASE WHEN …) 聚合列）与 {@code preFilter}
 * （各单元谓词 OR 预过滤）由 {@code AbstractTagTableQueryBuilder} 渲染——仅后端生成片段，
 * 条件值一律经 {@code #{query.tagValues[i]}} 绑定，请求值绝不拼入。
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class TagFrameRangeQuery {

    /** 投影列：clip_id, target_id, result_source, u{n}_first / u{n}_last 聚合列 */
    private String selectColumns;

    /** 各单元谓词 OR 连接的预过滤（可为 null） */
    private String preFilter;

    /** selectColumns 中占位符对应的绑定值（按渲染顺序） */
    private List<Object> tagValues;

    /** 当前页 clip 编号（数仓 clip_id），空集合时 XML 走 1=0 安全分支 */
    private List<String> clipNos;

    /** clip_start_date 范围起（ISO yyyy-MM-dd） */
    private String dtStart;

    /** clip_start_date 范围止（ISO yyyy-MM-dd） */
    private String dtEnd;
}

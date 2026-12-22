package com.deepway.adc.datamini.dal.mapper.selectdb.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * 标签汇总分组清单行 — {@code v_tag_code_stat_clip_di} 按 (tag_code, tag_value, result_source) 的分组结果
 * <p>
 * 数仓分组统计表是本接口展示哪些行的**唯一权威**：明细表有段但本清单无对应分组时丢弃该段。
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class TagGroupRow {

    /** 所属 Clip 业务编号（批量查询时由 SQL 带出；单 clip 点查为 null） */
    private String clipNo;

    /** 标签编码 */
    private String tagCode;

    /** 标签名称（同组内多行取 MAX 收敛，防脏数据行翻倍） */
    private String tagName;

    /** 标签值类型（NUMBER / BOOL / JSON 时不展示值，分组退化为 code + 来源） */
    private String valueType;

    /** 标签值 */
    private String tagValue;

    /** 结果来源 */
    private String resultSource;
}

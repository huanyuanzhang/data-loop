package com.deepway.adc.datamini.dal.mapper.selectdb.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * Clip 标签生成日期汇总行 — {@code v_dwd_clip_tag_date} 批量查询结果（每 clip 一行）。
 * <p>
 * 批量汇总链路一次 IN 取回多 clip 的 tag_date 原文，月份并集收敛在 Java 侧
 * （ClipTagSummaryServiceImpl）完成，SQL 不做日期运算。
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class ClipTagDateDO {

    /** 所属 Clip 业务编号（clip_id 列装 clip_no，与 v_tag_code_stat_clip_di 同口径） */
    private String clipId;

    /** 标签生成日期汇总原文（去重、逗号分隔、乱序的 yyyy-MM-dd 串，如 2026-09-01,2026-09-14） */
    private String tagDate;
}
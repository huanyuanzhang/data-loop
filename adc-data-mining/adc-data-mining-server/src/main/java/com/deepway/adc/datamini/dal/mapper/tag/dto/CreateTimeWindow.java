package com.deepway.adc.datamini.dal.mapper.tag.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;

/**
 * {@code infra_tag_result.create_time} 时间分区窗口（左闭右开）。
 * <p>
 * 服务层按「数仓标签生成月份 + 当月」在 Java 侧用 {@code YearMonth} 展开成窗口后下推，
 * SQL 只渲染裸区间 {@code create_time >= startInclusive AND create_time < endExclusive}，
 * 不在 SQL 内做任何日期运算，保证每个 OR 分支都直接约束分区键、分区裁剪逐分支生效。
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class CreateTimeWindow {

    /** 窗口起点（含） */
    private LocalDateTime startInclusive;

    /** 窗口终点（不含） */
    private LocalDateTime endExclusive;
}

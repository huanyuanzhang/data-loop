package com.deepway.adc.datamini.service.dto.query;

import com.deepway.adc.datamini.service.adapter.DataSourceAdapter;

import java.util.List;

/**
 * 查询执行计划
 */
public record QueryPlan(
        List<SourcePlan> sourcePlans
) {
    /**
     * 单源执行计划
     */
    public record SourcePlan(
            String sourceName,
            DataSourceAdapter adapter
    ) {
    }
}

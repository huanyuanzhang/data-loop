package com.deepway.adc.datamini.service.adapter;

import com.deepway.adc.datamini.controller.vo.clip.ConditionGroupReqVO;
import com.deepway.adc.datamini.service.dto.query.AggregationSpec;
import com.deepway.adc.datamini.service.dto.query.QueryContext;
import com.deepway.adc.datamini.service.dto.query.SourceAggResult;
import com.deepway.adc.datamini.service.dto.query.SourceCountResult;
import com.deepway.adc.datamini.service.dto.query.SourceQueryResult;

import java.util.Set;

/**
 * 数据源适配器 SPI 核心接口
 */
public interface DataSourceAdapter {

    /** 源标识，如 "metadata", "tagging" */
    String getSourceName();

    /** 声明支持的条件字段 */
    Set<String> getSupportedFields();

    /** 是否支持当前条件组 */
    boolean supports(ConditionGroupReqVO conditions);

    /** 执行查询，返回 Clip ID 集合 */
    SourceQueryResult query(QueryContext context);

    /** 执行聚合，返回分布/统计 */
    SourceAggResult aggregate(QueryContext context, AggregationSpec spec);

    /** 执行计数 */
    SourceCountResult count(QueryContext context);
}

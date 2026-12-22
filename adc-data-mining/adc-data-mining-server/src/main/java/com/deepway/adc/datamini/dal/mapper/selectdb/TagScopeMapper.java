package com.deepway.adc.datamini.dal.mapper.selectdb;

import com.deepway.adc.datamini.dal.mapper.selectdb.dto.TagScopeRow;
import org.apache.ibatis.annotations.Mapper;

import java.util.List;

/**
 * 标签实体范围 Mapper — 读取 ETL 派生的 v_tag_code_entity_type（正确性底座，非性能提示）
 * <p>
 * 表极小、变更频率与 ETL 一致，由 {@link com.deepway.adc.datamini.service.adapter.tagging.TagScopeRegistry}
 * 带 TTL 缓存后供查询链路上限使用，不每次查库。
 * 一个标签可能命中多个范围，实际使用的范围由 TagScopeRegistry 按
 * clip(ego) &gt; target &gt; frame 优先次序在内存中判定。
 */
@Mapper
public interface TagScopeMapper {

    /**
     * 全量读取标签实体范围表（tag_code + 四个范围标志位，一个标签一行）
     *
     * @return 全部范围行
     */
    List<TagScopeRow> selectAllScopes();
}

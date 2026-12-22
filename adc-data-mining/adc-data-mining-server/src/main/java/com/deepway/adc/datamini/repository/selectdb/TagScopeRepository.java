package com.deepway.adc.datamini.repository.selectdb;

import com.deepway.adc.datamini.dal.mapper.selectdb.TagScopeMapper;
import com.deepway.adc.datamini.dal.mapper.selectdb.dto.TagScopeRow;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.util.List;

/**
 * 标签实体范围 Repository（SelectDB v_tag_code_entity_type，ETL 派生的正确性底座）。
 * <p>
 * 表极小且随 ETL 变更，缓存由上层 TagScopeRegistry 负责，本层每次直读。
 */
@Repository
public class TagScopeRepository {

    @Resource
    private TagScopeMapper tagScopeMapper;

    /** 全量读取标签实体范围行，一个标签一行、可命中多个范围标志位。 */
    public List<TagScopeRow> selectAllScopes() {
        return tagScopeMapper.selectAllScopes();
    }

}

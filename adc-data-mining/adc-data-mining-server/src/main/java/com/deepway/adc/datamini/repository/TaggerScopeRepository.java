package com.deepway.adc.datamini.repository;

import com.deepway.adc.datamini.dal.dataobject.TaggerScopeDO;
import com.deepway.adc.datamini.dal.mapper.TaggerScopeMapper;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.List;

/**
 * Tagger 适用范围 Repository（PostgreSQL tagger_scope，设计文档 §4.2），
 * 集中封装适用规则的增删改查与启用状态批量查询。
 */
@Repository
public class TaggerScopeRepository {

    @Resource
    private TaggerScopeMapper taggerScopeMapper;

    /**
     * 插入适用规则
     */
    public int insert(TaggerScopeDO scope) {
        return taggerScopeMapper.insert(scope);
    }

    /**
     * 按主键查询
     */
    public TaggerScopeDO selectById(Long id) {
        return taggerScopeMapper.selectById(id);
    }

    /**
     * 按 (tagger, sourceType) 查询（唯一约束兜底 / upsert 定位）
     */
    public TaggerScopeDO selectByTaggerIdAndSourceType(Long taggerId, String sourceType) {
        return taggerScopeMapper.selectByTaggerIdAndSourceType(taggerId, sourceType);
    }

    /**
     * 某 tagger 的全部适用规则（G2 详情页）
     */
    public List<TaggerScopeDO> selectByTaggerId(Long taggerId) {
        return taggerScopeMapper.selectByTaggerId(taggerId);
    }

    /**
     * 批量查启用的适用规则（Requirement 判定引擎 §3.6 Step 2/3）
     */
    public List<TaggerScopeDO> selectEnabledByTaggerIds(List<Long> taggerIds) {
        return taggerScopeMapper.selectEnabledByTaggerIds(taggerIds);
    }

    /**
     * 更新（enabled / effective_from / effective_to）
     */
    public int update(Long id, Boolean enabled, LocalDateTime effectiveFrom, LocalDateTime effectiveTo) {
        return taggerScopeMapper.update(id, enabled, effectiveFrom, effectiveTo);
    }

    /**
     * 删除适用规则
     */
    public int deleteById(Long id) {
        return taggerScopeMapper.deleteById(id);
    }
}

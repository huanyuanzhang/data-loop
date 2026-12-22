package com.deepway.adc.datamini.dal.mapper;

import com.deepway.adc.datamini.dal.dataobject.TaggerScopeDO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

/**
 * Tagger 适用范围 Mapper（PostgreSQL tagger_scope，设计文档 §4.2）
 */
@Mapper
public interface TaggerScopeMapper {

    /**
     * 插入适用规则
     */
    int insert(TaggerScopeDO scope);

    /**
     * 按主键查询
     */
    TaggerScopeDO selectById(@Param("id") Long id);

    /**
     * 按 (tagger, sourceType) 查询（唯一约束兜底 / upsert 定位）
     */
    TaggerScopeDO selectByTaggerIdAndSourceType(@Param("taggerId") Long taggerId,
                                                @Param("sourceType") String sourceType);

    /**
     * 某 tagger 的全部适用规则（G2 详情页）
     */
    List<TaggerScopeDO> selectByTaggerId(@Param("taggerId") Long taggerId);

    /**
     * 批量查启用的适用规则（Requirement 判定引擎 §3.6 Step 2/3）
     */
    List<TaggerScopeDO> selectEnabledByTaggerIds(@Param("taggerIds") List<Long> taggerIds);

    /**
     * 更新（enabled / effective_from / effective_to）
     */
    int update(@Param("id") Long id,
               @Param("enabled") Boolean enabled,
               @Param("effectiveFrom") java.time.LocalDateTime effectiveFrom,
               @Param("effectiveTo") java.time.LocalDateTime effectiveTo);

    /**
     * 删除适用规则
     */
    int deleteById(@Param("id") Long id);
}

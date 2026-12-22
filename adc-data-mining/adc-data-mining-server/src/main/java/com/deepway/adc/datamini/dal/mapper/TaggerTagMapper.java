package com.deepway.adc.datamini.dal.mapper;

import com.deepway.adc.datamini.dal.dataobject.TaggerTagCountDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerTagDO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

/**
 * Tagger 标签关联 Mapper（PostgreSQL tagger_tag）
 * <p>
 * ⚠️ 所有 UPDATE 必须显式 SET update_time = NOW()（PG 无 ON UPDATE CURRENT_TIMESTAMP）；
 * 所有查询条件必须带 deleted = 0，以命中 uk_tagger_tag_active / idx_tagger_tag_code 两个部分索引。
 */
@Mapper
public interface TaggerTagMapper {

    /**
     * 某 tagger 的全部有效标签关联（值粒度）
     */
    List<TaggerTagDO> selectByTaggerCode(@Param("taggerCode") String taggerCode);

    /** 全部 tagger 已登记标签值（只统计未逻辑删除记录）。 */
    List<TaggerTagDO> selectAllActiveTagValues();

    /**
     * 按主键查询（含已删除行，由调用方判定状态）
     */
    TaggerTagDO selectById(@Param("id") Long id);

    /**
     * 按业务唯一键查询：taggerCode + tagCode + tagValue。
     * 同一唯一键最多一条有效行，历史逻辑删除行按 deleted 升序排在其后，故 LIMIT 1 优先取有效行。
     */
    TaggerTagDO selectByUk(@Param("taggerCode") String taggerCode, @Param("tagCode") String tagCode, @Param("tagValue") String tagValue);

    /**
     * 新增标签关联（回填自增主键）。
     * 唯一键冲突走 ON CONFLICT DO NOTHING，返回 1 = 本次插入，返回 0 = 已被其他事务抢先插入。
     */
    int insert(TaggerTagDO taggerTag);

    /**
     * 复活历史逻辑删除行：deleted 置 0 并覆盖 remark / tag_value_type
     */
    int reviveById(@Param("id") Long id, @Param("remark") String remark, @Param("tagValueType") String tagValueType);

    /**
     * 按主键逻辑删除（仅作用于未删除行，返回 0 表示已被删或不存在）
     */
    int logicalDeleteById(@Param("id") Long id);

    /**
     * 按标签维度批量逻辑删除某 tagger 名下该标签的全部有效行，返回删除行数
     */
    int logicalDeleteByTag(@Param("taggerCode") String taggerCode, @Param("tagCode") String tagCode);

    /**
     * 标签反查：按 tagCode（可选叠加 tagValue）统计命中的 tagger 及各家行数。
     * tagValue 为 null 时不限定标签值；为空串时匹配 NUMBER / STRING 的哨兵行。
     */
    List<TaggerTagCountDO> selectTaggerCodeCountsByTag(@Param("tagCode") String tagCode, @Param("tagValue") String tagValue);

    /**
     * 批量聚合：一次取回给定 tagger 列表各自的标签个数，避免列表页 N+1 查询。
     * 入参为空时调用方不得调用本方法（SQL 不做空集合保护）。
     */
    List<TaggerTagCountDO> countGroupByTaggerCodes(@Param("taggerCodes") List<String> taggerCodes);
}

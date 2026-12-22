package com.deepway.adc.datamini.dal.mapper;

import com.deepway.adc.datamini.dal.dataobject.TaggerVersionDO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;

/**
 * Tagger 版本表 Mapper（PostgreSQL tagger_version，设计文档 §4.2）
 */
@Mapper
public interface TaggerVersionMapper {

    /**
     * 插入版本（status=DEPRECATED 由 service 置好，登记默认废弃）
     */
    int insert(TaggerVersionDO version);

    /**
     * 按主键查询
     */
    TaggerVersionDO selectById(@Param("id") Long id);

    /**
     * 按 (tagger, version) 查询（重复登记校验）
     */
    TaggerVersionDO selectByTaggerIdAndVersion(@Param("taggerId") Long taggerId,
                                               @Param("version") String version);

    /**
     * 版本历史列表（G2 Tagger 详情页，按登记时间倒序）
     */
    List<TaggerVersionDO> selectByTaggerId(@Param("taggerId") Long taggerId);

    /**
     * 当前 ACTIVE 版本
     */
    TaggerVersionDO selectActiveByTaggerId(@Param("taggerId") Long taggerId);

    /**
     * 批量查 ACTIVE 版本（判定引擎 / 发起校验）
     */
    List<TaggerVersionDO> selectActiveByTaggerIds(@Param("taggerIds") List<Long> taggerIds);

    /**
     * 激活前置：将同 tagger 现有 ACTIVE 版本全部置 DEPRECATED
     */
    int deactivateAllByTaggerId(@Param("taggerId") Long taggerId);

    /**
     * 激活版本（置 ACTIVE + 激活留痕）
     */
    int activate(@Param("id") Long id,
                 @Param("taggerId") Long taggerId,
                 @Param("activatedBy") String activatedBy);
}

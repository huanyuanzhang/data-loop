package com.deepway.adc.datamini.repository;

import com.deepway.adc.datamini.dal.dataobject.TaggerVersionDO;
import com.deepway.adc.datamini.dal.mapper.TaggerVersionMapper;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.util.List;

/**
 * Tagger 版本表 Repository（PostgreSQL tagger_version，设计文档 §4.2），
 * 集中封装版本登记、查询与激活流转（单向变更流，同一 tagger 至多一个 ACTIVE）。
 */
@Repository
public class TaggerVersionRepository {

    @Resource
    private TaggerVersionMapper taggerVersionMapper;

    /**
     * 插入版本（status=DEPRECATED 由 service 置好，登记默认废弃）
     */
    public int insert(TaggerVersionDO version) {
        return taggerVersionMapper.insert(version);
    }

    /**
     * 按主键查询
     */
    public TaggerVersionDO selectById(Long id) {
        return taggerVersionMapper.selectById(id);
    }

    /**
     * 按 (tagger, version) 查询（重复登记校验）
     */
    public TaggerVersionDO selectByTaggerIdAndVersion(Long taggerId, String version) {
        return taggerVersionMapper.selectByTaggerIdAndVersion(taggerId, version);
    }

    /**
     * 版本历史列表（G2 Tagger 详情页，按登记时间倒序）
     */
    public List<TaggerVersionDO> selectByTaggerId(Long taggerId) {
        return taggerVersionMapper.selectByTaggerId(taggerId);
    }

    /**
     * 当前 ACTIVE 版本
     */
    public TaggerVersionDO selectActiveByTaggerId(Long taggerId) {
        return taggerVersionMapper.selectActiveByTaggerId(taggerId);
    }

    /**
     * 批量查 ACTIVE 版本（判定引擎 / 发起校验）
     */
    public List<TaggerVersionDO> selectActiveByTaggerIds(List<Long> taggerIds) {
        return taggerVersionMapper.selectActiveByTaggerIds(taggerIds);
    }

    /**
     * 激活前置：将同 tagger 现有 ACTIVE 版本全部置 DEPRECATED
     */
    public int deactivateAllByTaggerId(Long taggerId) {
        return taggerVersionMapper.deactivateAllByTaggerId(taggerId);
    }

    /**
     * 激活版本（置 ACTIVE + 激活留痕）
     */
    public int activate(Long id, Long taggerId, String activatedBy) {
        return taggerVersionMapper.activate(id, taggerId, activatedBy);
    }
}

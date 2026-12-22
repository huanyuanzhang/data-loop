package com.deepway.adc.datamini.repository;

import com.deepway.adc.datamini.dal.dataobject.TaggerTagCountDO;
import com.deepway.adc.datamini.dal.dataobject.TaggerTagDO;
import com.deepway.adc.datamini.dal.mapper.TaggerTagMapper;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.util.Collections;
import java.util.List;

/**
 * Tagger 标签关联 Repository（PostgreSQL tagger_tag），
 * 集中封装清单读取、保存（新增 / 复活）、逻辑删除与按标签维度的聚合统计。
 * <p>
 * ⚠️ 所有 UPDATE 必须显式 SET update_time = NOW()（PG 无 ON UPDATE CURRENT_TIMESTAMP）。
 */
@Repository
public class TaggerTagRepository {

    @Resource
    private TaggerTagMapper taggerTagMapper;

    /**
     * 某 tagger 的全部有效标签关联（值粒度）
     */
    public List<TaggerTagDO> selectByTaggerCode(String taggerCode) {
        return taggerTagMapper.selectByTaggerCode(taggerCode);
    }

    /** 全部 tagger 已登记标签值。 */
    public List<TaggerTagDO> selectAllActiveTagValues() {
        return taggerTagMapper.selectAllActiveTagValues();
    }

    /**
     * 按主键查询（含已删除行）
     */
    public TaggerTagDO selectById(Long id) {
        return taggerTagMapper.selectById(id);
    }

    /**
     * 按业务唯一键查询，有效行优先于历史逻辑删除行
     */
    public TaggerTagDO selectByUk(String taggerCode, String tagCode, String tagValue) {
        return taggerTagMapper.selectByUk(taggerCode, tagCode, tagValue);
    }

    /**
     * 新增标签关联（回填自增主键）
     */
    public int insert(TaggerTagDO taggerTag) {
        return taggerTagMapper.insert(taggerTag);
    }

    /**
     * 复活历史逻辑删除行，返回 0 表示该行已被其他事务抢先复活
     */
    public int reviveById(Long id, String remark, String tagValueType) {
        return taggerTagMapper.reviveById(id, remark, tagValueType);
    }

    /**
     * 按主键逻辑删除，返回 0 表示不存在或已删除
     */
    public int logicalDeleteById(Long id) {
        return taggerTagMapper.logicalDeleteById(id);
    }

    /**
     * 按标签维度批量逻辑删除，返回删除行数
     */
    public int logicalDeleteByTag(String taggerCode, String tagCode) {
        return taggerTagMapper.logicalDeleteByTag(taggerCode, tagCode);
    }

    /**
     * 标签反查：命中该标签（可叠加标签值）的 tagger 及各家行数
     */
    public List<TaggerTagCountDO> selectTaggerCodeCountsByTag(String tagCode, String tagValue) {
        return taggerTagMapper.selectTaggerCodeCountsByTag(tagCode, tagValue);
    }

    /**
     * 批量聚合给定 tagger 列表各自的标签个数；空入参直接返回空列表，不发起查询
     */
    public List<TaggerTagCountDO> countGroupByTaggerCodes(List<String> taggerCodes) {
        if (taggerCodes == null || taggerCodes.isEmpty()) {
            return Collections.emptyList();
        }
        return taggerTagMapper.countGroupByTaggerCodes(taggerCodes);
    }
}

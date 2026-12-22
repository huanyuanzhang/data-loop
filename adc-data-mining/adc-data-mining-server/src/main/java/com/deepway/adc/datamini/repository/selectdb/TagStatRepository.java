package com.deepway.adc.datamini.repository.selectdb;

import com.deepway.adc.datamini.dal.dataobject.TagStatResponseDO;
import com.deepway.adc.datamini.dal.mapper.selectdb.TagStatMapper;
import com.deepway.adc.datamini.dal.mapper.selectdb.dto.TagGroupRow;
import com.deepway.adc.datamini.dal.mapper.selectdb.dto.TagStatsRow;
import com.deepway.adc.datamini.repository.query.tag.TagSearchQuery;
import com.deepway.adc.datamini.repository.query.tag.TagStatWarehouseQuery;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.util.List;

/**
 * 标签统计 Repository（SelectDB），承载明细标签行与分布聚合两类读取。
 */
@Repository
public class TagStatRepository {

    @Resource
    private TagStatMapper tagStatMapper;

    /** 按 clip_no 集合批量取标签明细行，供详情页组装标签路径。 */
    public List<TagStatResponseDO> selectTagsByClipNos(List<String> clipNoList) {
        return tagStatMapper.selectTagsByClipNos(clipNoList);
    }

    /** 按 clip_no 取标签汇总分组清单（详见 {@link TagStatMapper#selectTagGroupsByClipNo}）。 */
    public List<TagGroupRow> selectTagGroupsByClipNo(String clipNo, List<String> includedTagCodes,
                                                     List<String> excludedTagCodes) {
        return tagStatMapper.selectTagGroupsByClipNo(clipNo, includedTagCodes, excludedTagCodes);
    }

    /** 按 clip_no 集合批量取标签汇总分组清单（详见 {@link TagStatMapper#selectTagGroupsByClipNos}）。 */
    public List<TagGroupRow> selectTagGroupsByClipNos(List<String> clipNos, List<String> includedTagCodes,
                                                      List<String> excludedTagCodes) {
        return tagStatMapper.selectTagGroupsByClipNos(clipNos, includedTagCodes, excludedTagCodes);
    }

    /** 分布统计聚合，按 query 的 groupBy 走 tag_value / tag_code / tag_value_combo 三种口径。 */
    public List<TagStatsRow> tagSearchStats(TagSearchQuery tagSearchQuery, List<String> excludedTagCodes) {
        return tagStatMapper.tagSearchStats(tagSearchQuery, excludedTagCodes);
    }

    /** dist-tag 快路径数仓直查统计（详见 {@link TagStatMapper#tagSearchStatsWarehouse}）。 */
    public List<TagStatsRow> tagSearchStatsWarehouse(TagStatWarehouseQuery query, List<String> excludedTagCodes) {
        return tagStatMapper.tagSearchStatsWarehouse(query, excludedTagCodes);
    }

}

package com.deepway.adc.datamini.repository.selectdb;

import com.deepway.adc.datamini.dal.dataobject.ClipDO;
import com.deepway.adc.datamini.dal.dataobject.DatasetPreheatStatusDO;
import com.deepway.adc.datamini.dal.dataobject.QualityBucketDO;
import com.deepway.adc.datamini.dal.dataobject.TimeBucketDO;
import com.deepway.adc.datamini.dal.mapper.ClipMapper;
import com.deepway.adc.datamini.dal.mapper.selectdb.ClipSelectdbMapper;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Map;

/**
 * Clip 基础信息 Repository（PostgreSQL dm_clip），集中封装 Clip 查询与分布统计。
 */
@Repository
public class ClipSelectdbRepository {

    @Resource
    private ClipSelectdbMapper clipSelectdbMapper;

    /** 按 metadata 条件游标翻页取 clip_no，跨源过滤由候选集合下推。 */
    public List<String> selectClipIdsByConditions(Map<String, Object> conditions, String cursor, int limit, List<String> candidateClipNoList) {
        return clipSelectdbMapper.selectClipIdsByConditions(conditions, cursor, limit, candidateClipNoList);
    }

    /** 按 metadata 条件统计去重 Clip 总数，不含游标与分页。 */
    public long selectCountByConditions(Map<String, Object> conditions, List<String> candidateClipNoList) {
        return clipSelectdbMapper.selectCountByConditions(conditions, candidateClipNoList);
    }

    /** 按业务编号集合批量查询 Clip，并联表带出制品类型列表。 */
    public List<ClipDO> selectByClipNos(List<String> clipNoList) {
        return clipSelectdbMapper.selectByClipNos(clipNoList);
    }

    /** 数据集条目预热状态回填：按 (dataset_id[, version_id]) + item_no 取 CLIP 条目的预热状态。 */
    public List<DatasetPreheatStatusDO> selectPreheatStatusByItemNos(Long datasetId, Long versionId, List<String> itemNos) {
        return clipSelectdbMapper.selectPreheatStatusByItemNos(datasetId, versionId, itemNos);
    }

}

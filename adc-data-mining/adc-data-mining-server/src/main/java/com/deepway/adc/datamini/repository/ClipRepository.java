package com.deepway.adc.datamini.repository;

import com.deepway.adc.datamini.dal.dataobject.ClipDO;
import com.deepway.adc.datamini.dal.dataobject.QualityBucketDO;
import com.deepway.adc.datamini.dal.dataobject.TimeBucketDO;
import com.deepway.adc.datamini.dal.mapper.ClipMapper;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Map;

/**
 * Clip 基础信息 Repository（PostgreSQL dm_clip），集中封装 Clip 查询与分布统计。
 */
@Repository
public class ClipRepository {

    @Resource
    private ClipMapper clipMapper;

    /** 按主键集合批量查询 Clip，并联表带出制品类型列表。 */
    public List<ClipDO> selectAndArtifactByClipIds(List<Long> clipIdList) {
        return clipMapper.selectAndArtifactByClipIds(clipIdList);
    }

    /** 按业务编号集合批量查询 Clip，并联表带出制品类型列表。 */
    public List<ClipDO> selectAndArtifactByClipNos(List<String> clipNoList) {
        return clipMapper.selectAndArtifactByClipNos(clipNoList);
    }

    /** 按 metadata 条件游标翻页取 clip_no，跨源过滤由候选集合下推。 */
    public List<String> selectClipIdsByConditions(Map<String, Object> conditions, String cursor, int limit, List<String> candidateClipNoList) {
        return clipMapper.selectClipIdsByConditions(conditions, cursor, limit, candidateClipNoList);
    }

    /** 按 metadata 条件统计去重 Clip 总数，不含游标与分页。 */
    public long selectCountByConditions(Map<String, Object> conditions, List<String> candidateClipNoList) {
        return clipMapper.selectCountByConditions(conditions, candidateClipNoList);
    }

    /** 按 metadata 条件页码分页查询 Clip 行（offset/limit 放进 conditions，ORDER BY id），单步取回可直接复核。 */
    public List<ClipDO> selectClipsByConditions(Map<String, Object> conditions, List<String> candidateClipNoList) {
        return clipMapper.selectClipsByConditions(conditions, candidateClipNoList);
    }

    /** 按 dateFormat 分组统计时间分布。 */
    public List<TimeBucketDO> selectTimeDistribution(Map<String, Object> conditions, String dateFormat, List<String> candidateClipNoList) {
        return clipMapper.selectTimeDistribution(conditions, dateFormat, candidateClipNoList);
    }

    /** 按 quality_status 分组统计质量分布。 */
    public List<QualityBucketDO> selectQualityDistribution(Map<String, Object> conditions, List<String> candidateClipNoList) {
        return clipMapper.selectQualityDistribution(conditions, candidateClipNoList);
    }

    /** 按 clip_no 查询单条 Clip。 */
    public ClipDO selectClipByClipNo(String clipNo) {
        return clipMapper.selectClipByClipNo(clipNo);
    }

    /** 按 clip_no 列表批量查询 Clip（发起报文取 vehicle_id 用）。 */
    public List<ClipDO> selectByClipNos(List<String> clipNos) {
        return clipMapper.selectByClipNos(clipNos);
    }

}

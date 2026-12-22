package com.deepway.adc.datamini.dal.mapper;

import com.deepway.adc.datamini.dal.dataobject.ClipDO;
import com.deepway.adc.datamini.dal.dataobject.QualityBucketDO;
import com.deepway.adc.datamini.dal.dataobject.TimeBucketDO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;
import java.util.Map;

/**
 * Clip 基础信息 Mapper（PostgreSQL）
 */
@Mapper
public interface ClipMapper {

    /**
     * 按 clip_no 列表批量查询 Clip 基础信息
     */
    List<ClipDO> selectAndArtifactByClipIds(@Param("clipIds") List<Long> clipIds);

    /**
     * 按 clip_no 列表批量查询 Clip 基础信息
     */
    List<ClipDO> selectAndArtifactByClipNos(@Param("clipNos") List<String> clipNos);


    ClipDO selectClipByClipNo(@Param("clipNo") String clipNo);

    /**
     * 按 clip_no 列表批量查询 Clip（发起报文取 vehicle_id 用）
     */
    List<ClipDO> selectByClipNos(@Param("clipNos") List<String> clipNos);

    // ==================== 分布统计 ====================

    /**
     * 时间分布：按 interval 分组 collect_time
     *
     * @param conditions 过滤条件
     * @param dateFormat 日期格式（PostgreSQL TO_CHAR 格式，如 YYYY-MM-DD）
     * @param clipIds    预过滤 clipId 集合（可为空）
     * @return 时间桶列表
     */
    List<TimeBucketDO> selectTimeDistribution(@Param("conditions") Map<String, Object> conditions, @Param("dateFormat") String dateFormat, @Param("clipIds") List<String> clipIds);

    /**
     * 质量分布：按 quality_status 分组
     *
     * @param conditions 过滤条件
     * @param clipIds    预过滤 clipId 集合（可为空）
     * @return 质量桶列表
     */
    List<QualityBucketDO> selectQualityDistribution(@Param("conditions") Map<String, Object> conditions, @Param("clipIds") List<String> clipIds);

    /**
     * 按条件查询匹配的 clip_id 集合
     * @param conditions metadata 过滤条件（vehicleIds、collectTimeStart/End、sourceTypes、qualityStatus）
     * @param cursor     游标 clip_id，查询 id &gt; cursor 的记录
     * @param limit      返回条数上限
     * @param clipIds    候选 clip_id 列表
     * @return clip_id 列表（String 类型，按 id ASC 排序）
     */
    List<String> selectClipIdsByConditions(@Param("conditions") Map<String, Object> conditions,
                                           @Param("cursor") String cursor,
                                           @Param("limit") int limit,
                                           @Param("clipIds") List<String> clipIds);

    /**
     * 按条件查询满足条件的数据总量（不含游标/分页）
     * @param conditions metadata 过滤条件
     * @param clipIds    候选 clip_id 列表（跨源过滤下推）
     * @return 满足条件的去重 clip 总数
     */
    long selectCountByConditions(@Param("conditions") Map<String, Object> conditions,
                                 @Param("clipIds") List<String> clipIds);

    /**
     * 按条件查询 Clip 行（页码分页：conditions.limit / conditions.offset，ORDER BY id 稳定排序，页码独立可跳取）
     * @param conditions metadata 过滤条件 + limit/offset
     * @param clipIds    候选 clip_id 列表（跨源过滤下推）
     * @return Clip 行列表
     */
    List<ClipDO> selectClipsByConditions(@Param("conditions") Map<String, Object> conditions,
                                         @Param("clipIds") List<String> clipIds);
}

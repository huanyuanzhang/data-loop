package com.deepway.adc.datamini.dal.mapper.selectdb;

import com.deepway.adc.datamini.dal.dataobject.ClipDO;
import com.deepway.adc.datamini.dal.dataobject.DatasetPreheatStatusDO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.List;
import java.util.Map;

/**
 * Clip 基础信息 Mapper（SelectDB）
 */
@Mapper
public interface ClipSelectdbMapper {
    
    // ==================== 分布统计 ====================

    /**
     * 时间分布：按 interval 分组 collect_time
     *
     * @param conditions 过滤条件
     * @param dateFormat 日期格式（SelectDB TO_CHAR 格式，如 YYYY-MM-DD）
     * @param clipIds    预过滤 clipId 集合（可为空）
     * @return 时间桶列表
     */
    List<ClipSelectdbMapper.TimeBucketDO> selectTimeDistribution(@Param("conditions") Map<String, Object> conditions,
                                                                 @Param("dateFormat") String dateFormat,
                                                                 @Param("clipIds") List<String> clipIds);

    /**
     * 质量分布：按 quality_status 分组
     *
     * @param conditions 过滤条件
     * @param clipIds    预过滤 clipId 集合（可为空）
     * @return 质量桶列表
     */
    List<ClipSelectdbMapper.QualityBucketDO> selectQualityDistribution(@Param("conditions") Map<String, Object> conditions,
                                                                       @Param("clipIds") List<String> clipIds);

    // ==================== 嵌套 DO ====================

    /**
     * 时间分布桶
     */
    record TimeBucketDO(String timeLabel, String start, String end, long count) {}

    /**
     * 质量分布桶
     */
    record QualityBucketDO(String qualityStatus, long count) {}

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
     * 数据集条目预热状态回填查询：按 (dataset_id[, version_id]) + item_no 取 CLIP 条目的预热状态
     * @param datasetId 数据集 ID
     * @param versionId 版本 ID（可为空）
     * @param itemNos   clip 编号列表
     * @return 预热状态行（itemNo → preheatStatus / gtPreheatStatus 原文）
     */
    List<DatasetPreheatStatusDO> selectPreheatStatusByItemNos(@Param("datasetId") Long datasetId,
                                                              @Param("versionId") Long versionId,
                                                              @Param("itemNos") List<String> itemNos);

    List<ClipDO> selectByClipNos(@Param("clipNos") List<String> clipNos);
}

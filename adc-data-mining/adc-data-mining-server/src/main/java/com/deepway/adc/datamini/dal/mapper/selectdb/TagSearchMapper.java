package com.deepway.adc.datamini.dal.mapper.selectdb;

import com.deepway.adc.datamini.dal.mapper.selectdb.dto.TagClipRow;
import com.deepway.adc.datamini.repository.query.tag.TagFrameRangeQuery;
import com.deepway.adc.datamini.repository.query.tag.TagSearchQuery;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

import java.util.LinkedHashMap;
import java.util.List;

/** 标签检索 Mapper，FRAME 与 COMBINE 视图使用独立的分页和计数方法。 */
@Mapper
public interface TagSearchMapper {

    /** FRAME 分页，tagWhereClause 为完整 SELECT 或块级谓词片段。 */
    List<TagClipRow> tagSearchClipUnified(@Param("query") TagSearchQuery query);

    /** FRAME 计数，query 不含游标与分页约束。 */
    long tagSearchCountUnified(@Param("query") TagSearchQuery query);

    List<TagClipRow> tagSearchClipCombine(@Param("query") TagSearchQuery query);

    long tagSearchCountCombine(@Param("query") TagSearchQuery query);

    /**
     * COMBINE 命中首尾帧聚合：按 clip_id + target_id 输出各计算单元 MIN/MAX(frame_ts) 宽行，
     * 每行一个 LinkedHashMap（列名 → 值）。clipNos 为空时安全返回空集（1=0）。
     */
    List<LinkedHashMap<String, Object>> tagFrameRangeCombine(@Param("query") TagFrameRangeQuery query);
}

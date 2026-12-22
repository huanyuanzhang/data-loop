package com.deepway.adc.data.collection.dal.mapper.tagging;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.deepway.adc.data.collection.dal.dataobject.tagging.TagTaskDO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;

/**
 * 打标作业 Mapper。
 */
@Mapper
public interface TagTaskMapper extends BaseMapper<TagTaskDO> {

    /**
     * 原子增减作业未作废记录数 record_count。SQL 见 mapper/tagging/TagTaskMapper.xml。
     */
    int updateRecordCount(@Param("taskId") Long taskId, @Param("delta") int delta, @Param("updater") String updater);

    /**
     * 用一条新记录的起止刷新作业的时间边界：first_record_time 取更小、last_record_time 取更大，
     * 只在有值时收缩/扩张，避免并发读改写丢更新。SQL 见 mapper/tagging/TagTaskMapper.xml。
     */
    int expandRecordTimeBounds(@Param("taskId") Long taskId, @Param("startTime") Long startTime, @Param("endTime") Long endTime, @Param("updater") String updater);
}

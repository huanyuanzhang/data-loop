package com.deepway.adc.data.collection.dal.postgresql.trigger;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerDataDO;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/**
 * dm_trigger_data 只读 Mapper。
 * <p>
 * 仅用于查询合并模块的处理结果（有记录即代表已合并），不提供任何写方法。
 */
@Mapper
public interface TriggerDataMapper extends BaseMapper<TriggerDataDO> {

    /**
     * 按事件ID统计合并记录数，大于 0 即认为该事件数据已被合并模块处理。
     */
    @Select("SELECT COUNT(1) FROM dm_trigger_data WHERE event_id = #{eventId}")
    long countByEventId(@Param("eventId") String eventId);

}

package com.deepway.adc.data.collection.dal.postgresql.trigger;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.deepway.adc.data.collection.dal.dataobject.trigger.TriggerDefDO;
import org.apache.ibatis.annotations.Mapper;

@Mapper
public interface TriggerDefMapper extends BaseMapper<TriggerDefDO> {
}

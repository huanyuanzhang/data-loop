package com.deepway.adc.data.collection.dal.postgresql.system;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.deepway.adc.data.collection.dal.dataobject.system.SystemUserDO;
import org.apache.ibatis.annotations.Mapper;

@Mapper
public interface SystemUserMapper extends BaseMapper<SystemUserDO> {
}

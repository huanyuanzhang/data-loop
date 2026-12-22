package com.deepway.adc.data.management.service.datajob.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.deepway.adc.data.management.service.datajob.entity.DataJobDO;
import org.apache.ibatis.annotations.Mapper;

/**
 * 作业 Mapper
 */
@Mapper
public interface DataJobMapper extends BaseMapper<DataJobDO> {
}

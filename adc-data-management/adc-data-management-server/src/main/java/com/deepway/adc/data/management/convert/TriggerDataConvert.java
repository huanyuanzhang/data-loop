package com.deepway.adc.data.management.convert;

import com.deepway.adc.data.management.controller.admin.trigger.vo.TriggerDataRespVO;
import com.deepway.adc.data.management.dal.dataobject.trigger.TriggerDataDO;
import org.mapstruct.Mapper;
import org.mapstruct.factory.Mappers;

import java.util.List;

/**
 * 触发数据 Convert
 */
@Mapper
public interface TriggerDataConvert {

    TriggerDataConvert INSTANCE = Mappers.getMapper(TriggerDataConvert.class);

    List<TriggerDataRespVO> convertToRespVOList(List<TriggerDataDO> dataList);

}

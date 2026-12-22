package com.deepway.adc.data.management.convert;

import com.deepway.adc.data.management.controller.admin.rawdata.vo.RawDataRespVO;
import com.deepway.adc.data.management.dal.dataobject.rawdata.RawDataDO;
import org.mapstruct.Mapper;
import org.mapstruct.factory.Mappers;

import java.util.List;

@Mapper
public interface RawDataConvert {

    RawDataConvert INSTANCE = Mappers.getMapper(RawDataConvert.class);

    RawDataRespVO convert(RawDataDO bean);

    List<RawDataRespVO> convertList(List<RawDataDO> list);

}

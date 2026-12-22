package com.deepway.adc.data.management.convert;

import com.deepway.adc.data.management.controller.admin.slice.vo.SliceDataRespVO;
import com.deepway.adc.data.management.dal.dataobject.slice.SliceDataDO;
import org.mapstruct.Mapper;
import org.mapstruct.factory.Mappers;

import java.util.List;

@Mapper
public interface SliceDataConvert {

    SliceDataConvert INSTANCE = Mappers.getMapper(SliceDataConvert.class);

    List<SliceDataRespVO> convertToRespVOList(List<SliceDataDO> sliceDataList);

}

package com.deepway.adc.data.management.convert;

import com.deepway.adc.data.management.controller.admin.dataset.vo.TagKeyDetailRespVO;
import com.deepway.adc.data.management.framework.rpc.tagdist.TagKeyItemResp;
import org.mapstruct.Mapper;
import org.mapstruct.factory.Mappers;

import java.util.List;

/**
 * 标签统计 Convert
 */
@Mapper
public interface TagDistConvert {

    TagDistConvert INSTANCE = Mappers.getMapper(TagDistConvert.class);

    List<TagKeyDetailRespVO> convertKeyDetailList(List<TagKeyItemResp> keys);

}

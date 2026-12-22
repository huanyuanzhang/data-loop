package com.deepway.adc.data.management.convert;

import com.alibaba.fastjson.JSON;
import com.alibaba.fastjson.TypeReference;
import com.deepway.adc.data.management.controller.admin.clip.vo.ClipBagFileRefRespVO;
import com.deepway.adc.data.management.controller.admin.clip.vo.ClipBySourceRefRespVO;
import com.deepway.adc.data.management.controller.admin.clip.vo.ClipRespVO;
import com.deepway.adc.data.management.dto.ClipDTO;
import com.deepway.adc.data.management.dal.dataobject.clip.ClipBagFileRefDO;
import com.deepway.adc.data.management.dal.dataobject.clip.ClipDO;
import org.mapstruct.Mapper;
import org.mapstruct.Mapping;
import org.mapstruct.factory.Mappers;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Mapper
public interface ClipDataConvert {

    ClipDataConvert INSTANCE = Mappers.getMapper(ClipDataConvert.class);

    @Mapping(target = "artifactCount", ignore = true)
    ClipRespVO convert(ClipDO clip);

    List<ClipRespVO> convertList(List<ClipDO> list);

    List<ClipBySourceRefRespVO> convertSourceRefList(List<ClipDO> list);

    ClipDTO convertToDTO(ClipBySourceRefRespVO vo);

    List<ClipDTO> convertToDTOList(List<ClipBySourceRefRespVO> list);

    List<ClipBagFileRefRespVO> convertBagRefList(List<ClipBagFileRefDO> list);

    /**
     * labelStatus 透传：按 taskType 原样解析 JSON，不限定字段，后续扩展键无需改代码
     */
    default Map<String, Object> mapLabelStatus(String labelStatus) {
        if (labelStatus == null || labelStatus.isBlank()) {
            return new LinkedHashMap<>();
        }
        return JSON.parseObject(labelStatus, new TypeReference<LinkedHashMap<String, Object>>() {});
    }

}

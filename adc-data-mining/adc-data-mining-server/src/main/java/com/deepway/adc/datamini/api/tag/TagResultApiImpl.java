package com.deepway.adc.datamini.api.tag;

import com.deepway.adc.datamini.api.tag.dto.TagResultBatchSaveReqDTO;
import com.deepway.adc.datamini.api.tag.dto.TagResultDeleteByEntityReqDTO;
import com.deepway.adc.datamini.api.tag.dto.TagResultListByEntityReqDTO;
import com.deepway.adc.datamini.api.tag.dto.TagResultRespDTO;
import com.deepway.adc.datamini.controller.vo.tag.TagResultSaveReqVO;
import com.deepway.adc.datamini.service.TagResultService;
import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.common.util.object.BeanUtils;
import jakarta.annotation.Resource;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

/**
 * 标签结果 RPC 服务实现，路径与请求体由 {@link TagResultApi} 声明。
 */
@RestController // 提供 RESTful API 接口，给 Feign 调用
@Validated
public class TagResultApiImpl implements TagResultApi {

    @Resource
    private TagResultService tagResultService;

    @Override
    public CommonResult<Boolean> createTagResult(TagResultBatchSaveReqDTO tagResultBatchSaveReqDTO) {
        List<TagResultSaveReqVO> tagResultSaveReqVOList = BeanUtils.toBean(tagResultBatchSaveReqDTO.getResults(), TagResultSaveReqVO.class);
        tagResultService.createResults(tagResultSaveReqVOList);
        return success(true);
    }

    @Override
    public CommonResult<Integer> deleteByEntity(TagResultDeleteByEntityReqDTO tagResultDeleteByEntityReqDTO) {
        int deletedCount = tagResultService.deleteByEntity(tagResultDeleteByEntityReqDTO.getEntityType(), tagResultDeleteByEntityReqDTO.getEntityId(), tagResultDeleteByEntityReqDTO.getSource());
        return success(deletedCount);
    }

    @Override
    public CommonResult<List<TagResultRespDTO>> listByEntity(TagResultListByEntityReqDTO tagResultListByEntityReqDTO) {
        return success(BeanUtils.toBean(tagResultService.listByEntity(
                tagResultListByEntityReqDTO.getEntityType(), tagResultListByEntityReqDTO.getEntityId(),
                tagResultListByEntityReqDTO.getSource(), tagResultListByEntityReqDTO.getResultSources(),
                tagResultListByEntityReqDTO.getCreateTimeStart(),
                tagResultListByEntityReqDTO.getCreateTimeEnd()), TagResultRespDTO.class));
    }

}

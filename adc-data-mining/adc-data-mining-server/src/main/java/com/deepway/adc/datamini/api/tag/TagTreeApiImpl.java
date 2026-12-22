package com.deepway.adc.datamini.api.tag;

import com.deepway.adc.datamini.api.tag.dto.resp.TagTreeRespDTO;
import com.deepway.adc.datamini.controller.vo.tag.TagTreeRespVO;
import com.deepway.adc.datamini.service.TagTreeService;
import com.deepway.adc.framework.common.pojo.CommonResult;
import com.deepway.adc.framework.common.util.object.BeanUtils;
import jakarta.annotation.Resource;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

import static com.deepway.adc.framework.common.pojo.CommonResult.success;

/**
 * 标签树 RPC 服务实现，路径与参数由 {@link TagTreeApi} 声明。
 */
@RestController // 提供 RESTful API 接口，给 Feign 调用
@Validated
public class TagTreeApiImpl implements TagTreeApi {

    @Resource
    private TagTreeService tagTreeService;

    @Override
    public CommonResult<List<String>> listDescendantTagCodes(String categoryCode) {
        return success(tagTreeService.listDescendantTagCodes(categoryCode));
    }

    @Override
    public CommonResult<TagTreeRespDTO> getPublishedTagTree() {
        TagTreeRespVO respVO = tagTreeService.getPublishedTagTree();
        return success(BeanUtils.toBean(respVO,TagTreeRespDTO.class));
    }
}

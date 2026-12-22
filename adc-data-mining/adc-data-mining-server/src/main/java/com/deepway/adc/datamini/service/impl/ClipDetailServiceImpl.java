package com.deepway.adc.datamini.service.impl;

import com.deepway.adc.datamini.controller.vo.clip.ClipRespVO;
import com.deepway.adc.datamini.service.ClipDetailService;
import com.deepway.adc.datamini.service.support.ClipDetailFetcher;
import jakarta.annotation.Resource;
import org.springframework.stereotype.Service;
import org.springframework.validation.annotation.Validated;

import java.util.List;

import static com.deepway.adc.datamini.enums.ErrorCodeConstants.CLIP_NOT_FOUND;
import static com.deepway.adc.framework.common.exception.util.ServiceExceptionUtil.exception;

/**
 * Clip 详情服务实现
 */
@Service
@Validated
public class ClipDetailServiceImpl implements ClipDetailService {

    @Resource
    private ClipDetailFetcher detailFetcher;

    @Override
    public ClipRespVO getDetail(String clipNo) {
        List<ClipRespVO> clips = detailFetcher.fetchByClipNo(List.of(clipNo));
        if (clips.isEmpty()) {
            throw exception(CLIP_NOT_FOUND);
        }
        return clips.get(0);
    }

}

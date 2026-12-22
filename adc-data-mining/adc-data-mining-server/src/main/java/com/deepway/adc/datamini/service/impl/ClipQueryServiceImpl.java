package com.deepway.adc.datamini.service.impl;

import com.deepway.adc.datamini.controller.vo.clip.ClipNoListRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipQueryConditionReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipQueryReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipQueryRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipStatisticsRespVO;
import com.deepway.adc.datamini.controller.vo.clip.TagFrameRangeReqVO;
import com.deepway.adc.datamini.controller.vo.clip.TagFrameRangeRespVO;
import com.deepway.adc.datamini.service.ClipQueryService;
import com.deepway.adc.datamini.service.support.QueryEngine;
import com.deepway.adc.datamini.service.support.TagFrameRangeService;
import jakarta.annotation.Resource;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.validation.annotation.Validated;

import java.util.List;

@Service
@Validated
public class ClipQueryServiceImpl implements ClipQueryService {

    @Resource
    private QueryEngine queryEngine;
    @Resource
    private TagFrameRangeService tagFrameRangeService;

    /** clipNoList 结果数量上限：下传引擎，命中数达标立即停止查询并返回 */
    @Value("${dataclip.query.clip-no-list.max-size:10000}")
    private int clipNoListMaxSize;

    @Override
    public ClipQueryRespVO query(ClipQueryReqVO request) {
        ClipQueryRespVO response = queryEngine.execute(request);
        // 首尾帧可用性标记（本地判断，不查库）：策略支持 + 请求含可计算标签单元；
        // 前端据此决定是否展示入口按钮，点击后按 clipNo 调 POST /clips/tagHitFrameRange
        response.setTagFrameRangeAvailable(tagFrameRangeService.available(request.getTagFilter()));
        return response;
    }

    @Override
    public ClipStatisticsRespVO statistics(ClipQueryConditionReqVO request) {
        return queryEngine.count(request);
    }

    @Override
    public ClipNoListRespVO clipNoList(ClipQueryConditionReqVO request) {
        return new ClipNoListRespVO(queryEngine.intersectClipNoList(request.getCollectTime(), request.getDataset(),
                request.getMetadataFilter(), request.getTagFilter(), request.getResultSources(), clipNoListMaxSize));
    }

    @Override
    public List<TagFrameRangeRespVO> tagHitFrameRange(TagFrameRangeReqVO request) {
        return tagFrameRangeService.query(request);
    }
}

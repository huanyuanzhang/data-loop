package com.deepway.adc.datamini.service;

import com.deepway.adc.datamini.controller.vo.clip.ClipNoListRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipQueryConditionReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipQueryReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipQueryRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipStatisticsRespVO;
import com.deepway.adc.datamini.controller.vo.clip.TagFrameRangeReqVO;
import com.deepway.adc.datamini.controller.vo.clip.TagFrameRangeRespVO;

import java.util.List;

public interface ClipQueryService {
    ClipQueryRespVO query(ClipQueryReqVO request);

    ClipStatisticsRespVO statistics(ClipQueryConditionReqVO request);

    /**
     * 全量 clipNo 查询（/clips/clipNoList）：按条件返回命中 clipNo，不分页；
     * 命中数达到上限即停止查询并返回已取得的条数，不报错
     */
    ClipNoListRespVO clipNoList(ClipQueryConditionReqVO request);

    /**
     * 单个 clip 的标签条件命中首尾帧查询（/clips/tagHitFrameRange）；
     * 搜索接口不再批量回填首尾帧，由本独立接口按 clipNo 提供。
     */
    List<TagFrameRangeRespVO> tagHitFrameRange(TagFrameRangeReqVO request);
}

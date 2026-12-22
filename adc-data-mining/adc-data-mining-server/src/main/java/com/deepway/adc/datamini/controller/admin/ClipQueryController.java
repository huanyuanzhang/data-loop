package com.deepway.adc.datamini.controller.admin;

import com.deepway.adc.datamini.controller.vo.clip.ClipNoListRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipQueryConditionReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipQueryReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipQueryRespVO;
import com.deepway.adc.datamini.controller.vo.clip.ClipStatisticsRespVO;
import com.deepway.adc.datamini.controller.vo.clip.TagFrameRangeReqVO;
import com.deepway.adc.datamini.controller.vo.clip.TagFrameRangeRespVO;
import com.deepway.adc.datamini.service.ClipQueryService;
import com.deepway.adc.framework.common.pojo.CommonResult;
import io.swagger.v3.oas.annotations.Operation;
import jakarta.annotation.Resource;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * Clip 查询控制器
 */
@RestController
@RequestMapping("/clips")
public class ClipQueryController {

    @Resource
    private ClipQueryService clipQueryService;

    @Operation(summary = "Clip 分页查询")
    @PostMapping("/query")
    public CommonResult<ClipQueryRespVO> query(@Valid @RequestBody ClipQueryReqVO request) {
        return CommonResult.success(clipQueryService.query(request));
    }

    @Operation(summary = "Clip 统计查询")
    @PostMapping("/statistics")
    public CommonResult<ClipStatisticsRespVO> statistics(@Valid @RequestBody ClipQueryConditionReqVO request) {
        return CommonResult.success(clipQueryService.statistics(request));
    }

    /**
     * 条件与 /query 一致（page/sort 不生效）；返回顺序为标签批次升序，
     * 命中数达到数量上限即停止查询并返回已取得的 clipNo（不报错）。
     */
    @Operation(summary = "Clip 编号全量查询（仅返回 clipNoList，不分页）")
    @PostMapping("/clipNoList")
    public CommonResult<ClipNoListRespVO> clipNoList(@Valid @RequestBody ClipQueryConditionReqVO request) {
        return CommonResult.success(clipQueryService.clipNoList(request));
    }

    /**
     * 标签条件命中首尾帧按 clipNo 单查：入参条件与 /query 一致（collectTime / tagFilter），
     * 搜索接口不再批量回填 tagFrameRanges，需要时逐个调用本接口。
     */
    @Operation(summary = "Clip 标签条件命中首尾帧查询（单个 clipNo）")
    @PostMapping("/tagHitFrameRange")
    public CommonResult<List<TagFrameRangeRespVO>> tagHitFrameRange(@Valid @RequestBody TagFrameRangeReqVO request) {
        return CommonResult.success(clipQueryService.tagHitFrameRange(request));
    }
}

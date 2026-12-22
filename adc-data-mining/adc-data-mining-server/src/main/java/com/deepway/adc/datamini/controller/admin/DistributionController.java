package com.deepway.adc.datamini.controller.admin;

import com.deepway.adc.datamini.controller.vo.distribution.AllDistributionRespVO;
import com.deepway.adc.datamini.controller.vo.distribution.DistributionReqVO;
import com.deepway.adc.datamini.controller.vo.distribution.QualityDistributionRespVO;
import com.deepway.adc.datamini.controller.vo.distribution.TagDistributionRespVO;
import com.deepway.adc.datamini.controller.vo.distribution.TimeDistributionRespVO;
import com.deepway.adc.datamini.service.DistributionService;
import com.deepway.adc.framework.common.pojo.CommonResult;
import io.swagger.v3.oas.annotations.Operation;
import jakarta.annotation.Resource;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 分布统计控制器
 */
@RestController
@RequestMapping("/clips/distribution")
public class DistributionController {

    @Resource
    private DistributionService distributionService;

    @Operation(summary = "标签分布统计")
    @PostMapping("/tags")
    public CommonResult<TagDistributionRespVO> tagDistribution(@Valid @RequestBody DistributionReqVO request) {
        return CommonResult.success(distributionService.tagDistribution(request));
    }

    @Operation(summary = "时间分布统计")
    @PostMapping("/time")
    public CommonResult<TimeDistributionRespVO> timeDistribution(@Valid @RequestBody DistributionReqVO request) {
        return CommonResult.success(distributionService.timeDistribution(request));
    }

    @Operation(summary = "质量分布统计")
    @PostMapping("/quality")
    public CommonResult<QualityDistributionRespVO> qualityDistribution(@Valid @RequestBody DistributionReqVO request) {
        return CommonResult.success(distributionService.qualityDistribution(request));
    }

    @Operation(summary = "全量分布统计（标签+时间+质量）")
    @PostMapping("/all")
    public CommonResult<AllDistributionRespVO> allDistributions(@Valid @RequestBody DistributionReqVO request) {
        return CommonResult.success(distributionService.allDistributions(request));
    }
}

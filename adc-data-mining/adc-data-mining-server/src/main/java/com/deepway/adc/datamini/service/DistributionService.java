package com.deepway.adc.datamini.service;

import com.deepway.adc.datamini.controller.vo.distribution.AllDistributionRespVO;
import com.deepway.adc.datamini.controller.vo.distribution.DistributionReqVO;
import com.deepway.adc.datamini.controller.vo.distribution.QualityDistributionRespVO;
import com.deepway.adc.datamini.controller.vo.distribution.TagDistributionRespVO;
import com.deepway.adc.datamini.controller.vo.distribution.TimeDistributionRespVO;

public interface DistributionService {
    TagDistributionRespVO tagDistribution(DistributionReqVO request);
    TimeDistributionRespVO timeDistribution(DistributionReqVO request);
    QualityDistributionRespVO qualityDistribution(DistributionReqVO request);

    /**
     * 并行执行三种分布统计，聚合为单一响应返回
     * <p>
     * 每种分布独立配备 per-source 熔断器与超时配置，部分失败时保留成功结果。
     */
    AllDistributionRespVO allDistributions(DistributionReqVO request);
}

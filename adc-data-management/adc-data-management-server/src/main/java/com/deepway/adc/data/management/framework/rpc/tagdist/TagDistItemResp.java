package com.deepway.adc.data.management.framework.rpc.tagdist;

import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.Data;

import java.math.BigDecimal;

/**
 * 数据集标签分布单项（外部标签分布接口返回，透传给前端）
 */
@Data
public class TagDistItemResp {

    /**
     * 一级场景
     */
    @JsonProperty("scenario_l1")
    private String scenarioL1;

    /**
     * 二级场景
     */
    @JsonProperty("scenario_l2")
    private String scenarioL2;

    /**
     * 标签
     */
    @JsonProperty("label")
    private String label;

    /**
     * 出现次数
     */
    @JsonProperty("occ_cnt")
    private Long occCnt;

    /**
     * 命中 clip 数
     */
    @JsonProperty("clip_cnt")
    private Long clipCnt;

    /**
     * 数据集 clip 总数
     */
    @JsonProperty("total_clips")
    private Long totalClips;

    /**
     * 命中 clip 占比（百分比）
     */
    @JsonProperty("clip_pct")
    private BigDecimal clipPct;

}

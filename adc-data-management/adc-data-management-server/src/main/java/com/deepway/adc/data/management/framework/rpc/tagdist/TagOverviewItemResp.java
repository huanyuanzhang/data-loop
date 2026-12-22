package com.deepway.adc.data.management.framework.rpc.tagdist;

import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.Data;

import java.math.BigDecimal;

/**
 * 数据集标签总览单项（外部标签总览接口返回，透传给前端）
 */
@Data
public class TagOverviewItemResp {

    /**
     * 统计层级：CATEGORY | ...
     */
    @JsonProperty("stat_level")
    private String statLevel;

    /**
     * 一级场景编码
     */
    @JsonProperty("scenario_l1_code")
    private String scenarioL1Code;

    /**
     * 一级场景
     */
    @JsonProperty("scenario_l1")
    private String scenarioL1;

    /**
     * 二级场景编码
     */
    @JsonProperty("scenario_l2_code")
    private String scenarioL2Code;

    /**
     * 二级场景
     */
    @JsonProperty("scenario_l2")
    private String scenarioL2;

    /**
     * 三级场景编码
     */
    @JsonProperty("scenario_l3_code")
    private String scenarioL3Code;

    /**
     * 三级场景
     */
    @JsonProperty("scenario_l3")
    private String scenarioL3;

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
     * 命中 clip 占比
     */
    @JsonProperty("clip_pct")
    private BigDecimal clipPct;

    /**
     * 已有标签数
     */
    @JsonProperty("tag_cnt")
    private Long tagCnt;

    /**
     * 缺失标签数
     */
    @JsonProperty("missing_cnt")
    private Long missingCnt;

    /**
     * 标签键数
     */
    @JsonProperty("tag_key_cnt")
    private Long tagKeyCnt;

}

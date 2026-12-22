package com.deepway.adc.data.management.framework.rpc.tagdist;

import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.Data;

import java.math.BigDecimal;

/**
 * 数据集标签 KEY 统计单项（外部标签 KEY 接口返回，按二级场景聚合标签 KEY）
 */
@Data
public class TagKeyItemResp {

    /**
     * 统计层级：KEY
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
     * 标签 KEY 编码
     */
    @JsonProperty("scenario_key_code")
    private String scenarioKeyCode;

    /**
     * 标签 KEY 名称
     */
    @JsonProperty("scenario_key")
    private String scenarioKey;

    /**
     * 值类型：NUMBER | ENUM
     */
    @JsonProperty("value_type")
    private String valueType;

    /**
     * 值单位
     */
    @JsonProperty("value_unit")
    private String valueUnit;

    /**
     * 场景值最小值（ENUM 类型为空）
     */
    @JsonProperty("scenario_min_value")
    private BigDecimal scenarioMinValue;

    /**
     * 场景值最大值（ENUM 类型为空）
     */
    @JsonProperty("scenario_max_value")
    private BigDecimal scenarioMaxValue;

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
     * 缺失标签数（缺口值）
     */
    @JsonProperty("missing_cnt")
    private Long missingCnt;

}

package com.deepway.adc.data.management.framework.rpc.tagdist;

import com.fasterxml.jackson.annotation.JsonProperty;
import lombok.Data;

import java.math.BigDecimal;

/**
 * 数据集标签分布明细单项（外部标签明细接口返回，NUMBER 类型按分桶、ENUM 类型按枚举值统计）
 */
@Data
public class TagDetailItemResp {

    /**
     * 统计层级：NUMBER_BUCKET | VALUE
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
     * 分桶/枚举值（VALUE 层级为空）
     */
    @JsonProperty("scenario_value")
    private String scenarioValue;

    /**
     * 值类型：NUMBER | ENUM
     */
    @JsonProperty("value_type")
    private String valueType;

    /**
     * 桶下界/枚举值场景值最小值
     */
    @JsonProperty("scenario_min_value")
    private BigDecimal scenarioMinValue;

    /**
     * 桶上界/枚举值场景值最大值
     */
    @JsonProperty("scenario_max_value")
    private BigDecimal scenarioMaxValue;

    /**
     * 值单位
     */
    @JsonProperty("value_unit")
    private String valueUnit;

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

}

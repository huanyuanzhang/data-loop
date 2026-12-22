package com.deepway.adc.datamini.service.adapter.tagging;

import com.deepway.adc.datamini.controller.vo.clip.ConditionGroupReqVO;
import com.deepway.adc.datamini.controller.vo.clip.ConditionReqVO;
import com.deepway.adc.datamini.service.dto.query.TagScope;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.util.List;

/**
 * 帧范围计算单元 — 一个可独立计算命中首尾 frame_ts 的条件块（内部模型，不对外）
 * <ul>
 *   <li>EGO 单元：单个正向叶子条件（如"晴天"），首尾帧在 clip 级跨行合并</li>
 *   <li>TARGET 单元：身份锚及其跟随属性组成的条件簇（如"小型车+速度+距离"），
 *       簇内谓词必须在同一行（同一 target_id + frame_ts）成立，按 target_id 分行返回</li>
 * </ul>
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class TagFrameRangeUnit {

    /** 单元序号（提取器按请求条件顺序编号，从 1 起） */
    private int unitNo;

    /** EGO / TARGET（决定聚合行域与返回粒度） */
    private TagScope scope;

    /** 单元条件树（OR 单元保留原始组结构；AND 簇为合成 AND 组） */
    private ConditionGroupReqVO predicate;

    /** 单元内全部叶子（按原顺序），供响应标签组展示 */
    private List<ConditionReqVO> leafs;
}

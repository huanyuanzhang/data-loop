package com.deepway.adc.datamini.service.dto.tagger;

import lombok.Data;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

/**
 * 单 clip 判定结果（G4 判定引擎可观测输出）
 */
@Data
public class RequirementResolveResult {

    /** 上游业务编号 */
    private String clipNo;

    /** clip 来源类型 */
    private String sourceType;

    /** clip 创建时间（时间窗判定输入） */
    private LocalDateTime clipCreatedAt;

    /** 命中：应打标的 (tagger, 目标版本) 列表 */
    private List<RequirementMatchItem> matched = new ArrayList<>();

    /** 未命中：ONLINE tagger 未命中的原因解释 */
    private List<RequirementUnmatchItem> unmatched = new ArrayList<>();
}

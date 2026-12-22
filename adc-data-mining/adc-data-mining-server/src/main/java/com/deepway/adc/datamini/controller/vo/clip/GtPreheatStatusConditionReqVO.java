package com.deepway.adc.datamini.controller.vo.clip;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;

/**
 * GT 预热状态查询条件（gt_preheat_status jsonb 原文解析）
 * <p>
 * labelType 对应 task_type（gt_preheat_status 的 key），statuses 为该 labelType 下的状态多选。
 */
@Schema(description = "GT 预热状态查询条件")
@Data
public class GtPreheatStatusConditionReqVO {

    @Schema(description = "标注类型（task_type，GT 预热状态 json 的 key），如 occ / od", example = "occ")
    private String labelType;

    @Schema(description = "预热状态多选（READY/PENDING/RUNNING/FAILED 等）", example = "[\"RUNNING\"]")
    private List<String> statuses;
}

package com.deepway.adc.datamini.controller.vo.clip;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;
import java.util.List;

/**
 * 条件命中首尾帧范围（POST /clips/tagHitFrameRange 按 clipNo 单查返回；
 * 仅 COMBINE 表模式且有标签条件时非空，FRAME 模式与无标签条件时为空列表）
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
@Schema(description = "条件命中首尾帧范围")
public class TagFrameRangeRespVO implements Serializable {

    @Schema(description = "条件单元序号（按请求条件顺序编号，一次响应内稳定）", example = "1")
    private Integer unitNo;

    @Schema(description = "范围：EGO=自车条件 / TARGET=目标物条件组", example = "TARGET")
    private String scope;

    @Schema(description = "目标物 ID（TARGET 优先按 target_id 分行返回；仅命中无 target_id 行的兜底条目与 EGO 为 null）", example = "8264")
    private String targetId;

    @Schema(description = "命中帧的标签来源（按 result_source 分组，每个 (条件单元, target, 来源) 一行；来源为空时为 null）", example = "AI")
    private String resultSource;

    @Schema(description = "条件标签组")
    private List<TagItem> tags;

    @Schema(description = "首帧 frame_ts（字符串，避免前端 JS 精度丢失）", example = "1788921481945635000")
    private String firstFrameTs;

    @Schema(description = "尾帧 frame_ts（字符串）", example = "1788921489945635000")
    private String lastFrameTs;

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    @Schema(description = "条件标签项")
    public static class TagItem implements Serializable {

        @Schema(description = "标签编码", example = "tag_participant_type_vehicle")
        private String tagCode;

        @Schema(description = "标签名称（标签定义表缺失时回落为 tagCode）", example = "参与者车辆类型")
        private String tagName;

        @Schema(description = "请求条件值回显（区间为边界对象，多值为数组）")
        private Object value;
    }
}

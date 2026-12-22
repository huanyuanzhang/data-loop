package com.deepway.adc.datamini.controller.vo.clip;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;
import java.util.List;

/**
 * Clip 目标物按帧标签出参（GET /clips/tagSummary/targetFrames）— 表达目标物在某帧或某段帧上有哪些标签：
 * 全部标签范围一致时聚为一行；范围不一致时按断点精确分段拆行。
 * <p>
 * FRAME 命中帧把 CLIP 级标签区间断开：FRAME 帧段（单帧）合并展示覆盖该帧的 CLIP 级标签 + 帧级标签；
 * CLIP 区间未被 FRAME 命中的剩余部分单独成段，只列覆盖该段的 CLIP 级标签（同一条标签可出现在多个段）。
 * 段内标签 CLIP 级在前、FRAME 级在后（组内按去重键字典序），只保留展示必需的四个字段，
 * NUMBER / BOOL / JSON 等值类型原样展示 tagValue。
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Schema(description = "Clip 目标物按帧标签（标签组 × 首尾帧段）")
public class ClipTargetFramesRespVO implements Serializable {

    @Schema(description = "Clip 编号", example = "E2520_0038")
    private String clipNo;

    @Schema(description = "目标物标识（infra_tag_result.target_id）", example = "obj_3")
    private String targetId;

    @Schema(description = "段数量；无对齐帧或目标物无标签时为 0", example = "3")
    private Integer segmentCount;

    @Schema(description = "段列表，按首帧号升序；每段列出整段都命中的标签")
    private List<SegmentVO> segments;

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    @Schema(description = "标签段：一组标签 + 首尾帧")
    public static class SegmentVO implements Serializable {

        @Schema(description = "首帧 frame_ts（对齐帧的纳秒 ts，字符串避免前端 JS 精度丢失）",
                example = "1789450034487306000")
        private String firstFrameTs;

        @Schema(description = "尾帧 frame_ts（对齐帧的纳秒 ts，字符串）；FRAME 级行首尾帧值相同",
                example = "1789450094187306000")
        private String lastFrameTs;

        @Schema(description = "首帧编号（从 1 开始）", example = "4")
        private Integer firstFrameNo;

        @Schema(description = "尾帧编号（≥ 首帧编号）；FRAME 级行与首帧编号相同", example = "8")
        private Integer lastFrameNo;

        @Schema(description = "该段命中的标签列表：CLIP 级在前、FRAME 级在后（组内按去重键字典序），已去重")
        private List<TagVO> tags;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    @Schema(description = "段内标签条目（精简字段，降低响应体积）")
    public static class TagVO implements Serializable {

        @Schema(description = "标签名称（冗余列未回填时为 null）", example = "速度")
        private String tagName;

        @Schema(description = "值类型", example = "NUMBER")
        private String valueType;

        @Schema(description = "标签值（NUMBER / BOOL / JSON 等值类型原样返回）", example = "10.5")
        private String tagValue;

        @Schema(description = "层级：由命中行的 entity_type 派生（CLIP / FRAME）", example = "FRAME")
        private String level;
    }
}

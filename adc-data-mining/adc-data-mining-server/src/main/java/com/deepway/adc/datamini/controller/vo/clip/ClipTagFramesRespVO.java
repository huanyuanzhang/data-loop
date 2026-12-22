package com.deepway.adc.datamini.controller.vo.clip;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;
import java.util.List;

/**
 * Clip 标签命中帧明细出参（GET /clips/tagSummary/frames）— 给定标签分组的一个首尾帧段，
 * 返回段内命中的具体帧。
 * <p>
 * CLIP 级：clip 级标签只有区间，明细按对齐帧全集切出段内连续帧；FRAME 级：取 {@code infra_tag_result}
 * 的实际命中帧（按帧去重，跨 target 折叠），与汇总分组口径一致。
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Schema(description = "Clip 标签命中帧明细（按首尾帧段）")
public class ClipTagFramesRespVO implements Serializable {

    @Schema(description = "Clip 编号", example = "E2520_0038")
    private String clipNo;

    @Schema(description = "层级：CLIP（clip 级，段内连续对齐帧）/ FRAME（帧级，实际命中帧）", example = "FRAME")
    private String level;

    @Schema(description = "标签编码", example = "tag_ego_speed")
    private String tagCode;

    @Schema(description = "标签值（NUMBER / BOOL / JSON 等 valueless 类型恒为 null）", example = "80.5")
    private String tagValue;

    @Schema(description = "结果来源", example = "RULE")
    private String resultSource;

    @Schema(description = "请求段首帧编号（回显入参，从 1 开始）", example = "12")
    private Integer firstFrameNo;

    @Schema(description = "请求段尾帧编号（回显入参，从 1 开始）", example = "611")
    private Integer lastFrameNo;

    @Schema(description = "段内命中的帧数（等于 frames 长度；对齐帧为空或段区间整体越界时为 0）", example = "600")
    private Integer frameCount;

    @Schema(description = "段内命中的帧列表，按帧号升序；无命中时为空数组")
    private List<TagFrameVO> frames;

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    @Schema(description = "命中的单帧")
    public static class TagFrameVO implements Serializable {

        @Schema(description = "帧 frame_ts（纳秒，字符串避免前端 JS 精度丢失）", example = "1789450034487306000")
        private String frameTs;

        @Schema(description = "帧编号（从 1 开始）", example = "12")
        private Integer frameNo;
    }
}

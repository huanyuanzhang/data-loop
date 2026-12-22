package com.deepway.adc.datamini.controller.vo.clip;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;
import java.util.List;

/**
 * Clip 目标物列表出参（GET /clips/tagSummary/targets）— 单 clip 的全部目标物按
 * target_id 分组，每组给出该目标物的全部标签与汇总后的首尾帧。
 * <p>
 * 与标签汇总（{@code /clips/tagSummary/byNo}，标签 × 首尾帧）是两条独立链路，数据维度不同。
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Schema(description = "Clip 目标物列表（目标物 × 标签 × 首尾帧）")
public class ClipTargetListRespVO implements Serializable {

    @Schema(description = "Clip 编号", example = "E2520_0038")
    private String clipNo;

    @Schema(description = "目标物组列表，按 targetId 字典序；无目标物时为空数组")
    private List<TargetVO> targets;

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    @Schema(description = "目标物组")
    public static class TargetVO implements Serializable {

        @Schema(description = "目标物标识（infra_tag_result.target_id）", example = "obj_3")
        private String targetId;

        @Schema(description = "结果来源：取该目标物组内第一条标签的 resultSource（同一目标物的标签来源一致）",
                example = "AUTOLABEL")
        private String resultSource;

        @Schema(description = "目标物名称：该目标物标签中身份（目标物类型）标签的 tagName 与 tagValue 以「-」拼接"
                + "（tagName 为空时仅 tagValue；清单 dataclip.query.tag-scope.identity-tag-codes，与宽表查询锚判定共用）；"
                + "无身份标签或值为空时为 null",
                example = "车辆-小型车")
        private String targetName;

        @Schema(description = "首帧 frame_ts（对齐帧的纳秒 ts，字符串避免前端 JS 精度丢失）",
                example = "1789450034487306000")
        private String firstFrameTs;

        @Schema(description = "尾帧 frame_ts（对齐帧的纳秒 ts，字符串）", example = "1789450094187306000")
        private String lastFrameTs;

        @Schema(description = "首帧编号（从 1 开始）", example = "12")
        private Integer firstFrameNo;

        @Schema(description = "尾帧编号（从 1 开始）", example = "611")
        private Integer lastFrameNo;

        @Schema(description = "该目标物的标签列表，按 (tagCode, tagValue, resultSource) 字典序，已去重")
        private List<TagVO> tags;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    @Schema(description = "目标物标签条目")
    public static class TagVO implements Serializable {

        @Schema(description = "标签编码", example = "tag_participant_type_vehicle")
        private String tagCode;

        @Schema(description = "标签名称（冗余列未回填时为 null）", example = "车辆")
        private String tagName;

        @Schema(description = "标签编码路径（含末尾 tagCode 段；标签定义表未登记时为 null）",
                example = "cate_participant.cate_participant_type.tag_participant_type_vehicle")
        private String tagPath;

        @Schema(description = "目录名称路径（不含标签本身；无父目录或标签定义表未登记时为 null）",
                example = "交通参与者.目标物类型")
        private String categoryNamePath;

        @Schema(description = "值类型：NUMBER / BOOL / JSON 时不展示值（tagValue 为 null）", example = "ENUM")
        private String valueType;

        @Schema(description = "标签值（数值型 NUMBER / BOOL / JSON 恒为 null，前端按 valueType 决定是否展示值列）",
                example = "小型车")
        private String tagValue;

        @Schema(description = "结果来源", example = "AUTOLABEL")
        private String resultSource;

        @Schema(description = "层级：由命中行的 entity_type 派生（CLIP / FRAME）；两层都命中时取 FRAME",
                example = "CLIP")
        private String level;
    }
}

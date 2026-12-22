package com.deepway.adc.datamini.controller.vo.clip;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.io.Serializable;
import java.util.List;

/**
 * Clip 标签汇总出参（GET /clips/tagSummary/byNo）— 单 clip 的全部标签按
 * (tagCode, tagValue, resultSource) 分组，再按层级（level=CLIP/FRAME）拆分，每组带若干首尾帧段。
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Schema(description = "Clip 标签汇总（标签 × 首尾帧）")
public class ClipTagSummaryRespVO implements Serializable {

    @Schema(description = "Clip 编号", example = "E2520_0038")
    private String clipNo;

    @Schema(description = "对齐帧总数 N（dm_clip_frame.frame_ids 排序去重后的长度；无帧数据时为 0）", example = "6013")
    private Integer frameCount;

    @Schema(description = "是否发生段数截断（每分组 300 段 / 单 clip 总计 5000 段，超限按 firstFrameNo 升序保留前 N）",
            example = "false")
    private Boolean truncated;

    @Schema(description = "标签分组列表：分组间按 tagCode 字典序，同 tagCode 内按 tagValue、resultSource 次级排序")
    private List<TagGroupVO> groups;

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    @Schema(description = "标签分组")
    public static class TagGroupVO implements Serializable {

        @Schema(description = "标签编码", example = "tag_ego_speed")
        private String tagCode;

        @Schema(description = "标签名称", example = "自车速度")
        private String tagName;

        @Schema(description = "标签编码路径（含末尾 tagCode 段；标签定义表未登记时为 null）",
                example = "cate_ego.cate_ego_basic_status.tag_ego_speed")
        private String tagPath;

        @Schema(description = "目录名称路径（不含标签本身；无父目录或标签定义表未登记时为 null）",
                example = "自车.自车状态")
        private String categoryNamePath;

        @Schema(description = "标签值类型：通用/批量汇总接口 NUMBER / BOOL / JSON 时不展示值（tagValue 为 null）；"
                + "质量汇总接口（/tagSummary/quality/byNo）所有类型均展示值", example = "NUMBER")
        private String valueType;

        @Schema(description = "标签值（通用/批量汇总接口 NUMBER / BOOL / JSON 恒为 null，前端按 valueType 决定是否展示值列；"
                + "质量汇总接口所有类型原样返回，质量标签均 clip 级且值唯一）", example = "80.5")
        private String tagValue;

        @Schema(description = "结果来源", example = "RULE")
        private String resultSource;

        @Schema(description = "层级：CLIP（clip 级）/ FRAME（帧级）；统计表有分组但明细无段时为 null", example = "FRAME")
        private String level;

        @Schema(description = "首尾帧段列表，按 firstFrameNo 升序；统计表有分组但明细无段时为空数组")
        private List<TagSegmentVO> segments;
    }

    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    @Schema(description = "标签首尾帧段")
    public static class TagSegmentVO implements Serializable {

        @Schema(description = "首帧 frame_ts（对齐帧的纳秒 ts，字符串避免前端 JS 精度丢失）",
                example = "1789450034487306000")
        private String firstFrameTs;

        @Schema(description = "尾帧 frame_ts（对齐帧的纳秒 ts，字符串）", example = "1789450094187306000")
        private String lastFrameTs;

        @Schema(description = "首帧编号（从 1 开始）", example = "12")
        private Integer firstFrameNo;

        @Schema(description = "尾帧编号（从 1 开始；单帧段与 firstFrameNo 相同）", example = "611")
        private Integer lastFrameNo;
    }
}

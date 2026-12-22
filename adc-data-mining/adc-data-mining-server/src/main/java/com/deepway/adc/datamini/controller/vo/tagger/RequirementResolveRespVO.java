package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

/**
 * 单 clip 判定结果响应（替代 RequirementResolveResult 对外透出）
 */
@Data
@Schema(description = "单 clip 判定结果响应")
public class RequirementResolveRespVO {

    @Schema(description = "上游业务编号", example = "C20250115001")
    private String clipNo;

    @Schema(description = "Clip 来源类型", example = "ADC")
    private String sourceType;

    @Schema(description = "Clip 创建时间")
    private LocalDateTime clipCreatedAt;

    @Schema(description = "命中：应打标的 (tagger, 目标版本) 列表")
    private List<MatchItem> matched = new ArrayList<>();

    @Schema(description = "未命中：ONLINE tagger 未命中的原因解释")
    private List<UnmatchItem> unmatched = new ArrayList<>();

    @Data
    @Schema(description = "判定命中项")
    public static class MatchItem {

        @Schema(description = "Tagger ID", example = "1")
        private Long taggerId;

        @Schema(description = "Tagger 业务唯一码", example = "weather")
        private String taggerCode;

        @Schema(description = "Tagger 显示名", example = "天气标签器")
        private String taggerName;

        @Schema(description = "目标版本", example = "v1.4")
        private String targetVersion;
    }

    @Data
    @Schema(description = "判定未命中项")
    public static class UnmatchItem {

        @Schema(description = "Tagger ID", example = "1")
        private Long taggerId;

        @Schema(description = "Tagger 业务唯一码", example = "weather")
        private String taggerCode;

        @Schema(description = "Tagger 显示名", example = "天气标签器")
        private String taggerName;

        @Schema(description = "未命中原因（SCOPE_NOT_MATCHED / TIME_WINDOW_OUT / NO_ACTIVE_VERSION）",
                example = "SCOPE_NOT_MATCHED")
        private String reason;
    }
}

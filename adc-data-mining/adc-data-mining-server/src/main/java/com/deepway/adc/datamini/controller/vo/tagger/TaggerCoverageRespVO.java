package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 覆盖率展示响应（D-02 / §4.4）。
 * <p>
 * 取最新一批已完整发布快照逐分片展示：覆盖率 = C/N，N=0 显示「—（无适用数据）」，无完整快照显示「待统计」；
 * 快照目标版本与当前 ACTIVE 不一致时标「旧配置统计」。汇总按 sum(C)/sum(N) 需求数口径，不平均各分片百分比。
 */
@Data
@Schema(description = "Tagger 覆盖率展示")
public class TaggerCoverageRespVO {

    @Schema(description = "Tagger ID")
    private Long taggerId;

    @Schema(description = "Tagger 唯一码")
    private String taggerCode;

    @Schema(description = "当前 ACTIVE 版本（用于判定旧配置统计）")
    private String currentActiveVersion;

    @Schema(description = "是否存在已完整发布快照；false 时展示待统计")
    private boolean hasCompleteSnapshot;

    @Schema(description = "展示快照标识")
    private String snapshotId;

    @Schema(description = "快照生成时间")
    private LocalDateTime generatedAt;

    @Schema(description = "统计截止时点")
    private LocalDateTime statTime;

    @Schema(description = "事实水位")
    private String factWatermark;

    @Schema(description = "汇总应打 N（仅当前口径分片累计）")
    private Long overallRequiredN;

    @Schema(description = "汇总已达成 C（仅当前口径分片累计）")
    private Long overallAchievedC;

    @Schema(description = "汇总覆盖率（0~1）；无适用数据 / 待统计时为空")
    private Double overallCoverageRate;

    @Schema(description = "汇总覆盖率展示：百分比 / 「—（无适用数据）」 / 「待统计」")
    private String overallCoverageDisplay;

    @Schema(description = "分片明细")
    private List<Item> items;

    @Data
    @Schema(description = "覆盖率分片（来源类型 × 目标版本）")
    public static class Item {

        @Schema(description = "来源类型（NULL = 跨来源汇总）")
        private String sourceType;

        @Schema(description = "快照目标版本")
        private String targetVersion;

        @Schema(description = "应打 N")
        private Long requiredN;

        @Schema(description = "已达成 C")
        private Long achievedC;

        @Schema(description = "MISSING M")
        private Long missingM;

        @Schema(description = "STALE S")
        private Long staleS;

        @Schema(description = "缺口 G = M + S = N − C")
        private Long gapG;

        @Schema(description = "覆盖率（0~1）；N=0 时为空")
        private Double coverageRate;

        @Schema(description = "覆盖率展示：百分比 / 「—（无适用数据）」")
        private String coverageRateDisplay;

        @Schema(description = "是否旧配置统计（快照版本 != 当前 ACTIVE）")
        private boolean staleConfig;

        @Schema(description = "口径标签：当前口径 / 旧配置统计")
        private String statLabel;
    }
}

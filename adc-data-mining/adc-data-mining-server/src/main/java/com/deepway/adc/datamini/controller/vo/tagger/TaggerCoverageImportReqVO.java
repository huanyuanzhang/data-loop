package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 覆盖率快照导入请求（D-02 / §4.8）：数仓 T+1 完整发布的一批快照行。
 * <p>
 * 按 UK(snapshot_id, tagger_id, source_type, target_version) 幂等 upsert；completeFlag 标记发布完整性，
 * 仅 TRUE 的批次会被展示消费（半成品先落库但不覆盖最近成功快照）。
 */
@Data
@Schema(description = "覆盖率快照导入请求")
public class TaggerCoverageImportReqVO {

    @Schema(description = "唯一快照标识（数仓产出，同口径可比对）", requiredMode = Schema.RequiredMode.REQUIRED)
    private String snapshotId;

    @Schema(description = "发布完整性标记：TRUE = 本批已完整发布可展示；FALSE = 半成品不覆盖最近成功快照")
    private Boolean completeFlag;

    @Schema(description = "快照行列表（每行 = 一个 tagger 的一个来源/版本分片）")
    private List<Row> rows;

    @Data
    @Schema(description = "覆盖率快照行")
    public static class Row {

        @Schema(description = "所属 Tagger ID", requiredMode = Schema.RequiredMode.REQUIRED)
        private Long taggerId;

        @Schema(description = "来源类型分区（NULL = 跨来源汇总）")
        private String sourceType;

        @Schema(description = "clip 时间分区起点")
        private LocalDateTime clipTimeFrom;

        @Schema(description = "clip 时间分区终点")
        private LocalDateTime clipTimeTo;

        @Schema(description = "快照目标版本（配置快照）")
        private String targetVersion;

        @Schema(description = "应打 N：快照范围内 §3.6 去重 Requirement 数")
        private Long requiredN;

        @Schema(description = "已达成 C：N 中 achieved_version >= target_version 的数量")
        private Long achievedC;

        @Schema(description = "MISSING M：N 中 achieved 为空的数量（含无 status 行）")
        private Long missingM;

        @Schema(description = "STALE S：N 中 achieved 非空且低于目标版本的数量")
        private Long staleS;

        @Schema(description = "统计截止时点")
        private LocalDateTime statTime;

        @Schema(description = "事实水位（一致快照标识）")
        private String factWatermark;

        @Schema(description = "快照生成时间")
        private LocalDateTime generatedAt;
    }
}

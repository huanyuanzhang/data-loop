package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;
import java.util.List;

/**
 * 数仓结构化缺口候选导入请求（D-02 / D-03）。
 * <p>
 * 数仓 T+1 发现缺口后以结构化列表推送，应用侧按当前配置逐项复核后增量补入无主待处理缺口。
 * 与 {@link TaggerGapReconcileReqVO}（clipNos 列表入口）互为补充：
 * 本入口由数仓直接携带 (clipNo, taggerId, version, clipCreatedAt, sourceType) 五元组，
 * 应用侧不再查 Requirement 重新判定，仅校验 achieved 达标后 insertIgnore。
 */
@Data
@Schema(description = "数仓结构化缺口候选导入请求")
public class TaggerWarehouseGapImportReqVO {

    @Schema(description = "唯一快照标识（数仓产出，留痕 / 日志）")
    private String snapshotId;

    @Schema(description = "数仓缺口候选列表",
            requiredMode = Schema.RequiredMode.REQUIRED)
    private List<Candidate> candidates;

    @Schema(description = "是否清理无主多余行（默认 false）：仅删除复核后确认不再需要且无主（task_id IS NULL）的行")
    private Boolean cleanupObsolete;

    /** 数仓返回的单条缺口候选 */
    @Data
    @Schema(description = "数仓缺口候选项")
    public static class Candidate {

        @Schema(description = "上游业务编号（dm_clip.clip_no）",
                requiredMode = Schema.RequiredMode.REQUIRED)
        private String clipNo;

        @Schema(description = "目标 Tagger ID",
                requiredMode = Schema.RequiredMode.REQUIRED)
        private Long taggerId;

        @Schema(description = "目标版本（数仓侧按当时 ACTIVE 版本填入）",
                requiredMode = Schema.RequiredMode.REQUIRED)
        private String version;

        @Schema(description = "clip 创建时间（冗余，用于 gap 行初始化）")
        private LocalDateTime clipCreatedAt;

        @Schema(description = "来源类型（冗余，用于 gap 行初始化）")
        private String sourceType;
    }
}

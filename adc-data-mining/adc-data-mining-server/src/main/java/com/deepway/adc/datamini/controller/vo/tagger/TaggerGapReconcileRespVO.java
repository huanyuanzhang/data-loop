package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/**
 * gap 增量对账导入摘要（D-02）：按去重候选核算的互斥处理结论。
 * <p>
 * 两侧数量差异应先扣除这些正常原因，不能把「昨日发现量不等于今日新增量」直接当成判定 bug。
 */
@Data
@Schema(description = "gap 增量对账导入摘要")
public class TaggerGapReconcileRespVO {

    @Schema(description = "快照标识")
    private String snapshotId;

    @Schema(description = "候选 clip 总数")
    private int totalCandidates;

    @Schema(description = "新增：新补入的无主待处理缺口")
    private int insertedNew;

    @Schema(description = "新增新版本行：已存在更低版本行，按新 ACTIVE 新增一行（旧行不改写）")
    private int newVersionRow;

    @Schema(description = "已有：同 (clip, tagger, target_version) 行已存在，未覆盖既有归属 / 状态")
    private int alreadyExists;

    @Schema(description = "已达成：achieved_version >= target_version，不算缺口")
    private int alreadyAchieved;

    @Schema(description = "不再适用：候选 clip 当前无任何 Requirement 命中")
    private int notApplicable;

    @Schema(description = "待复核：clip 缺失 / 读取失败，不当成已覆盖或确认删除")
    private int needsReview;

    @Schema(description = "清理：无主且确认不再需要而删除的多余行（仅在开启清理时）")
    private int cleaned;

    @Schema(description = "待复核 clip 明细")
    private List<String> needsReviewClipNos = new ArrayList<>();

    public void incInsertedNew() {
        insertedNew++;
    }

    public void incNewVersionRow() {
        newVersionRow++;
    }

    public void incAlreadyExists() {
        alreadyExists++;
    }

    public void incAlreadyAchieved() {
        alreadyAchieved++;
    }

    public void incNotApplicable() {
        notApplicable++;
    }

    public void incNeedsReview() {
        needsReview++;
    }

    public void incCleaned() {
        cleaned++;
    }
}

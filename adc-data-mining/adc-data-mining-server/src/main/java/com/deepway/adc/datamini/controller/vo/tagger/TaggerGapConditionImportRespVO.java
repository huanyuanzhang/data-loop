package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.ArrayList;
import java.util.List;

/**
 * Tagger 缺口条件导入结果：导入互斥计数摘要 + 补扫扇出结果。
 * <p>
 * 扇出仅覆盖本次新插入缺口（alreadyExists 行不在扇出范围，重复导入不会再次扇出），按其 gap id 跨度
 * 冻结分段（D-04）；进度/暂停/恢复/关闭复用既有 /taggerBackfillTask/* 接口，taskId 供前端跳转作业详情。
 */
@Data
@Schema(description = "Tagger 缺口条件导入结果")
public class TaggerGapConditionImportRespVO {

    @Schema(description = "导入互斥计数摘要（新增/新版本行/已有/已达成/不适用/待复核）")
    private TaggerGapReconcileRespVO summary;

    @Schema(description = "是否中途终止（true 时部分页查询失败，summary 与 jobs 反映已成功处理部分，已插入缺口照常扇出）")
    private boolean aborted;

    @Schema(description = "终止原因：QUERY_FAILED（分页查询异常）")
    private String abortReason;

    @Schema(description = "扇出结果（每个有新插入缺口的 (tagger, targetVersion) 一行；无新插入时为空）")
    private List<DispatchJobItem> jobs = new ArrayList<>();

    /**
     * 扇出结果项：每命中 (tagger, targetVersion) 一行；跳过时 taskId 为 null 并给出原因。
     */
    @Data
    @Schema(description = "补扫扇出结果项")
    public static class DispatchJobItem {

        @Schema(description = "tagger id")
        private Long taggerId;

        @Schema(description = "tagger 编码")
        private String taggerCode;

        @Schema(description = "tagger 名称")
        private String taggerName;

        @Schema(description = "目标版本（创建时点当前 ACTIVE）")
        private String targetVersion;

        @Schema(description = "新建补扫作业行 id（跳过时为 null，可跳转既有补扫作业详情）")
        private Long taskId;

        @Schema(description = "本次新插入缺口数（导入期间同 tagger/版本的并发写入若落在作业 id 区间内会一并补扫，"
                + "作业实际处理量可能略大于此值）")
        private long newGapCount;

        @Schema(description = "是否跳过建作业")
        private boolean skipped;

        @Schema(description = "跳过原因：VERSION_DRIFT（导入后版本已切换）"
                + " / TAGGER_UNAVAILABLE（未上线/未绑流水线/无 ACTIVE 版本）/ CREATE_FAILED（创建异常）")
        private String skipReason;
    }
}

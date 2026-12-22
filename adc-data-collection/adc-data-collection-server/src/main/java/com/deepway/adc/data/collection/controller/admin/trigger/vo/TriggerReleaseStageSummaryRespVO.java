package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * 发布批次按灰度、正式两个阶段分别统计车辆下发状态，两阶段各自独立、互不覆盖。
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Schema(description = "管理后台 - Trigger 发布批次灰度/正式阶段车辆状态汇总 Response VO")
public class TriggerReleaseStageSummaryRespVO {

    @Schema(description = "发布批次", example = "batch-cfg-prod-v6-20260805150000")
    private String releaseBatch;

    @Schema(description = "配置 ID", example = "cfg_prod")
    private String configId;

    @Schema(description = "配置版本号", example = "6")
    private Integer version;

    @Schema(description = "批次当前所处阶段：gray/formal", example = "gray")
    private String releasePhase;

    @Schema(description = "批次当前状态", example = "gray_running")
    private String status;

    @Schema(description = "灰度阶段车辆状态汇总")
    private StageSummary gray;

    @Schema(description = "正式阶段车辆状态汇总")
    private StageSummary formal;

    /**
     * 单个阶段的车辆下发状态计数。total = successCount + failedCount + runningCount + pausedCount。
     */
    @Data
    @Builder
    @NoArgsConstructor
    @AllArgsConstructor
    @Schema(description = "单阶段车辆下发状态汇总")
    public static class StageSummary {

        @Schema(description = "阶段总车数")
        private Integer total;

        @Schema(description = "成功数")
        private Integer successCount;

        @Schema(description = "失败数（含 ACK 超时）")
        private Integer failedCount;

        @Schema(description = "下发中数（待下发、已发送待 ACK、待重试、重试中）")
        private Integer runningCount;

        @Schema(description = "暂停数")
        private Integer pausedCount;
    }
}

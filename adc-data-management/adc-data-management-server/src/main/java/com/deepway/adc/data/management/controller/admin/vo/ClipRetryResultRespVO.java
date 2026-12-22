package com.deepway.adc.data.management.controller.admin.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;

@Schema(description = "管理后台 - 重试切clip结果 Response VO")
@Data
public class ClipRetryResultRespVO {

    @Schema(description = "总条数", example = "10")
    private Integer total;

    @Schema(description = "触发成功条数", example = "8")
    private Integer successCount;

    @Schema(description = "逐条处理明细")
    private List<Item> items;

    @Schema(description = "单条处理明细")
    @Data
    public static class Item {

        @Schema(description = "来源数据编号（切片编号/原始数据编号）", example = "SL-E2520_0038-BAG-20260429104545592-001")
        private String sourceNo;

        @Schema(description = "是否触发成功", example = "true")
        private Boolean success;

        @Schema(description = "结果说明：触发成功原因/跳过原因/失败原因")
        private String message;
    }
}

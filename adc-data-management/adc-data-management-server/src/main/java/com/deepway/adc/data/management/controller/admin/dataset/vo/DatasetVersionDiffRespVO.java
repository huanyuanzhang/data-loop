package com.deepway.adc.data.management.controller.admin.dataset.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;

@Schema(description = "管理后台 - 数据集版本对比 Response VO")
@Data
public class DatasetVersionDiffRespVO {

    @Schema(description = "版本 1 ID")
    private Long versionId1;

    @Schema(description = "版本 2 ID")
    private Long versionId2;

    @Schema(description = "版本 1 条目数")
    private Integer totalCount1;

    @Schema(description = "版本 2 条目数")
    private Integer totalCount2;

    @Schema(description = "新增数（v2 有 v1 没有）")
    private Integer addedCount;

    @Schema(description = "移除数（v1 有 v2 没有）")
    private Integer removedCount;

    @Schema(description = "未变数（两边都有）")
    private Integer unchangedCount;

    @Schema(description = "新增条目列表")
    private List<DiffItem> addedItems;

    @Schema(description = "移除条目列表")
    private List<DiffItem> removedItems;

    @Data
    public static class DiffItem {

        @Schema(description = "条目 ID")
        private Long itemId;

        @Schema(description = "条目编号")
        private String itemNo;

        @Schema(description = "条目类型")
        private String itemType;
    }
}

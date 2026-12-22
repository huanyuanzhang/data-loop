package com.deepway.adc.data.management.controller.admin.dataset.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.Map;

@Schema(description = "管理后台 - 数据集批量添加 clip 条目 Response VO")
@Data
public class DatasetItemBatchAddClipsRespVO {

    @Schema(description = "写入的版本 ID（草稿 BUILDING）", example = "10")
    private Long versionId;

    @Schema(description = "本次实际新增条目数", example = "80")
    private Integer addedCount;

    @Schema(description = "已存在被跳过的条目数", example = "15")
    private Integer skippedExistingCount;

    @Schema(description = "校验失败条目数（clip 不存在/状态不满足）", example = "5")
    private Integer failedCount;

    @Schema(description = "校验失败明细：clipNo -> 原因")
    private Map<String, String> failedReasons;

    @Schema(description = "发布结果：publish=true 时返回，true 发布成功；false 发布失败（条目已加入，可手动重试发布）", example = "true")
    private Boolean published;

    @Schema(description = "发布失败原因（published=false 时返回）")
    private String publishFailedReason;
}

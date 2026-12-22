package com.deepway.adc.data.management.controller.admin.dataset.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.Map;

@Schema(description = "管理后台 - 数据集预览 Clip 行 VO")
@Data
public class DatasetPreviewClipVO {

    @Schema(description = "Clip ID", example = "1001")
    private Long clipId;

    @Schema(description = "Clip 编号", example = "clip_123_20260820_001")
    private String clipNo;

    @Schema(description = "生命周期状态：ACTIVE | ARCHIVED | DEPRECATED", example = "ACTIVE")
    private String lifecycleStatus;

    @Schema(description = "质检状态：PASS | WARNING | FAIL | UNKNOWN", example = "PASS")
    private String qualityStatus;

    @Schema(description = "处理状态：SEGMENTED | STANDARDIZING | STANDARDIZED | FAILED", example = "STANDARDIZED")
    private String processStatus;

    @Schema(description = "标注状态明细透传：{taskType: 明细 JSON 原样返回}，与 Clip 分页接口一致")
    private Map<String, Object> labelStatus;

    @Schema(description = "校验是否通过（可入集）", example = "true")
    private Boolean valid;

    @Schema(description = "备注（校验不通过原因）", example = "clip 未标准化（SEGMENTED）")
    private String remark;

}

package com.deepway.adc.data.management.controller.admin.dataset.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import lombok.Data;

import java.util.List;

@Schema(description = "管理后台 - 新建数据集前预览总览 Request VO")
@Data
public class DatasetPreviewOverviewReqVO {

    @Schema(description = "来源类型：MINING | MANUAL", requiredMode = Schema.RequiredMode.REQUIRED, example = "MINING")
    @NotBlank(message = "来源类型不能为空")
    private String sourceType;

    @Schema(description = "来源 ID（sourceType=MINING 时为挖掘任务ID）", example = "12345")
    private String sourceRefId;

    @Schema(description = "Clip 编号列表（sourceType=MANUAL 时必填）", example = "[\"clip_001\",\"clip_002\"]")
    private List<String> clipNoList;

    @Schema(description = "数据集使用类型：ANNOTATION 时剔除与 PingCode 切片时间重叠的日常采集 clip", example = "ANNOTATION")
    private String usageType;

}

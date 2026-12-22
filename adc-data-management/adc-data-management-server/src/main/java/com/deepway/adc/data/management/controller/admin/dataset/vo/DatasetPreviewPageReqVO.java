package com.deepway.adc.data.management.controller.admin.dataset.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import lombok.Data;

import java.util.List;

@Schema(description = "管理后台 - 新建数据集前预览分页 Request VO")
@Data
public class DatasetPreviewPageReqVO {

    @Schema(description = "来源类型：MINING | MANUAL", requiredMode = Schema.RequiredMode.REQUIRED, example = "MINING")
    @NotBlank(message = "来源类型不能为空")
    private String sourceType;

    @Schema(description = "来源 ID（sourceType=MINING 时为挖掘任务ID）", example = "12345")
    private String sourceRefId;

    @Schema(description = "Clip 编号列表（sourceType=MANUAL 时必填）", example = "[\"clip_001\",\"clip_002\"]")
    private List<String> clipNoList;

    @Schema(description = "数据集使用类型：ANNOTATION 时剔除与 PingCode 切片时间重叠的日常采集 clip", example = "ANNOTATION")
    private String usageType;

    @Schema(description = "页码（从 1 开始），默认 1", example = "1")
    @Min(value = 1, message = "页码最小为 1")
    private Integer pageNo = 1;

    @Schema(description = "每页条数，默认 50", example = "50")
    @Min(value = 1, message = "每页条数最小为 1")
    @Max(value = 500, message = "每页条数最大为 500")
    private Integer pageSize = 50;

}

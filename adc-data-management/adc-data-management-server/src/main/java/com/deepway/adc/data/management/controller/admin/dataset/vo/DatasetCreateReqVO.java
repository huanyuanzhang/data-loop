package com.deepway.adc.data.management.controller.admin.dataset.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import lombok.Data;

import java.util.List;

@Schema(description = "管理后台 - 数据集创建 Request VO")
@Data
public class DatasetCreateReqVO {

    @Schema(description = "数据集编号，为空时自动生成，插入重复时自动重新生成直至成功", example = "DS-CLIP-GENERAL-20260825143000")
    private String datasetNo;

    @Schema(description = "数据集名称", requiredMode = Schema.RequiredMode.REQUIRED, example = "cutin_rainy_1k")
    @NotBlank(message = "数据集名称不能为空")
    private String name;

    @Schema(description = "描述", example = "雨天 cut-in 场景数据集")
    private String description;

    @Schema(description = "数据集类型：CLIP | SLICE", example = "CLIP")
    private String datasetType;

    @Schema(description = "使用类型：GENERAL | ANNOTATION | GT | TRAINING | EVALUATION | SIMULATION", example = "GENERAL")
    private String usageType;

    @Schema(description = "来源类型：MINING | MANUAL | COLLECTION | IMPORT | DERIVED", requiredMode = Schema.RequiredMode.REQUIRED, example = "MANUAL")
    @NotBlank(message = "来源类型不能为空")
    private String sourceType;

    @Schema(description = "来源 ID", example = "12345")
    private String sourceRefId;

    @Schema(description = "任务类型", example = "3d_fusion")
    private String taskType;

    @Schema(description = "可见性：PRIVATE | TENANT | PUBLIC", example = "TENANT")
    private String visibility;

    @Schema(description = "标签（JSON 数组字符串）", example = "[\"rainy\",\"cut_in\"]")
    private String tags;

    @Schema(description = "元数据（JSON 对象字符串）", example = "{}")
    private String metadata;

    @Schema(description = "Clip 编号列表（sourceType=MANUAL 时用于初始化数据集条目）",
            example = "[\"clip_001\",\"clip_002\"]")
    private List<String> clipNoList;

    @Schema(description = "是否创建即发布：true 发布（MINING 来源为导入完成后自动发布），不传/false 保持草稿", example = "true")
    private Boolean publish;

    @Schema(description = "发布使用类型：SIMULATION 仿真 | REPLAY 回灌（仅 usageType=SIMULATION 且 publish=true 时必填，其余来源忽略）", example = "SIMULATION")
    private String publishUseType;

}

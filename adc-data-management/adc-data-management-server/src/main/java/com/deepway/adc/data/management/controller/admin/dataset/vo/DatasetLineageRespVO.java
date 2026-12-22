package com.deepway.adc.data.management.controller.admin.dataset.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;

@Schema(description = "管理后台 - 数据集血缘关系 Response VO")
@Data
public class DatasetLineageRespVO {

    @Schema(description = "主键", requiredMode = Schema.RequiredMode.REQUIRED, example = "1")
    private Long id;

    @Schema(description = "上游版本 ID")
    private Long fromVersionId;

    @Schema(description = "下游版本 ID")
    private Long toVersionId;

    @Schema(description = "关系类型：ANNOTATED | SPLIT | MERGED | FILTERED")
    private String relationType;

    @Schema(description = "外部引用类型：ANNOTATION_TASK | TRAINING_JOB | EVAL_JOB | SIM_JOB | MINING_JOB")
    private String externalRefType;

    @Schema(description = "外部引用 ID（标注任务号 / 作业 ID）")
    private String externalRefId;

    @Schema(description = "转换配置（JSONB）")
    private String transformConfig;

    @Schema(description = "创建时间")
    private LocalDateTime createTime;
}

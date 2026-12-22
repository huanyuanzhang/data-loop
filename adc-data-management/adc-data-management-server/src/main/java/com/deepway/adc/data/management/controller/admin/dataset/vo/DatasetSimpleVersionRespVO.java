package com.deepway.adc.data.management.controller.admin.dataset.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

@Schema(description = "管理后台 - 数据集版本精简信息（含预热状态）Response VO")
@Data
public class DatasetSimpleVersionRespVO {

    @Schema(description = "版本 ID", requiredMode = Schema.RequiredMode.REQUIRED, example = "1")
    private Long id;

    @Schema(description = "版本号", requiredMode = Schema.RequiredMode.REQUIRED, example = "V1")
    private String versionNo;

    @Schema(description = "条目数量", example = "100")
    private Integer itemCount;

    @Schema(description = "使用类型：SIMULATION 仿真 | REPLAY 回灌", example = "SIMULATION")
    private String useType;

    @Schema(description = "预热状态：PENDING | RUNNING | SUCCEEDED | PARTIAL | FAILED | CANCELLED", example = "SUCCEEDED")
    private String preheatStatus;

}

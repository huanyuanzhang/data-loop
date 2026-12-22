package com.deepway.adc.data.management.controller.admin.dataset.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

@Schema(description = "管理后台 - 数据集版本冻结 Request VO")
@Data
public class DatasetVersionFreezeReqVO {

    @Schema(description = "版本 ID", requiredMode = Schema.RequiredMode.REQUIRED, example = "1")
    @NotNull(message = "版本 ID 不能为空")
    private Long versionId;

    @Schema(description = "使用类型：SIMULATION 仿真 | REPLAY 回灌（仿真类型发布后触发预热）", example = "SIMULATION")
    private String useType;
}

package com.deepway.adc.data.management.controller.admin.dataset.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import lombok.Data;

@Schema(description = "管理后台 - 挖掘数据集同步 Request VO")
@Data
public class DatasetSyncReqVO {

    @Schema(description = "数据集 ID", requiredMode = Schema.RequiredMode.REQUIRED, example = "1")
    @NotNull(message = "数据集 ID 不能为空")
    private Long datasetId;

    @Schema(description = "挖掘轮次号：不传则同步挖掘任务最新轮次；传入则直接同步指定轮次（已导入/导入中则幂等跳过）",
            example = "3")
    @Positive(message = "挖掘轮次号必须为正整数")
    private Integer roundNo;
}

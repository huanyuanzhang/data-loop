package com.deepway.adc.data.management.controller.admin.dataset.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

import java.util.List;

@Schema(description = "管理后台 - 人工勾选 Clip 添加到数据集 Request VO")
@Data
public class DatasetItemBatchAddClipsReqVO {

    @Schema(description = "数据集 ID", requiredMode = Schema.RequiredMode.REQUIRED, example = "1")
    @NotNull(message = "数据集 ID 不能为空")
    private Long datasetId;

    @Schema(description = "Clip 编号列表", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotEmpty(message = "clipNoList 不能为空")
    private List<String> clipNoList;

    @Schema(description = "是否加入即发布：true 加入后发布最新草稿版本，不传/false 保持草稿", example = "true")
    private Boolean publish;

    @Schema(description = "发布使用类型：SIMULATION 仿真 | REPLAY 回灌（仅仿真数据集且 publish=true 时必填，其余数据集忽略）", example = "SIMULATION")
    private String publishUseType;
}

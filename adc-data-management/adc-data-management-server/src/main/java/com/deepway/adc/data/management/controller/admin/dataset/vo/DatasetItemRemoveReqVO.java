package com.deepway.adc.data.management.controller.admin.dataset.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

import java.util.List;

@Schema(description = "管理后台 - 数据集条目移除 Request VO")
@Data
public class DatasetItemRemoveReqVO {

    @Schema(description = "版本 ID", requiredMode = Schema.RequiredMode.REQUIRED, example = "1")
    @NotNull(message = "版本 ID 不能为空")
    private Long versionId;

    @Schema(description = "Clip 编号列表（CLIP 条目的 itemNo 即 clipNo）", requiredMode = Schema.RequiredMode.REQUIRED,
            example = "[\"clip_001\",\"clip_002\"]")
    @NotEmpty(message = "clipNoList 不能为空")
    private List<String> clipNoList;

}

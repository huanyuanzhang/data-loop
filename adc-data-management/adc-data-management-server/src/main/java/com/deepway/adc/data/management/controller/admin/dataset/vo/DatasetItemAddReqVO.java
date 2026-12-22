package com.deepway.adc.data.management.controller.admin.dataset.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

import java.util.List;

@Schema(description = "管理后台 - 数据集条目添加 Request VO")
@Data
public class DatasetItemAddReqVO {

    @Schema(description = "版本 ID", requiredMode = Schema.RequiredMode.REQUIRED, example = "1")
    @NotNull(message = "版本 ID 不能为空")
    private Long versionId;

    @Schema(description = "条目类型：CLIP | SLICE_DATA", requiredMode = Schema.RequiredMode.REQUIRED, example = "CLIP")
    @NotEmpty(message = "条目类型不能为空")
    private String itemType;

    @Schema(description = "条目引用 ID 列表", requiredMode = Schema.RequiredMode.REQUIRED, example = "[1001,1002]")
    @NotEmpty(message = "条目引用 ID 列表不能为空")
    private List<Long> itemRefIds;
}

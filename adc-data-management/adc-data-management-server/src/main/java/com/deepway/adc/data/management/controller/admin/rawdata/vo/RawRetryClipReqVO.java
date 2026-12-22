package com.deepway.adc.data.management.controller.admin.rawdata.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.util.List;

@Schema(description = "管理后台 - 原始数据重试切clip Request VO")
@Data
public class RawRetryClipReqVO {

    @Schema(description = "原始数据编号列表（仅master生效）", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotEmpty(message = "原始数据编号列表不能为空")
    @Size(max = 100, message = "单次最多重试 100 条")
    private List<String> rawDataNos;
}

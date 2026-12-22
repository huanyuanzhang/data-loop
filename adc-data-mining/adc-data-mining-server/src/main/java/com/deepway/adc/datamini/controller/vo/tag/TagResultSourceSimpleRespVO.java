package com.deepway.adc.datamini.controller.vo.tag;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * 标签结果来源枚举精简信息 RespVO，供前端渲染结果检索的来源下拉条件。
 */
@Schema(description = "管理后台 - 标签结果来源枚举精简信息 RespVO")
@Data
@NoArgsConstructor
@AllArgsConstructor
public class TagResultSourceSimpleRespVO {

    @Schema(description = "来源编码，写入与检索标签结果时使用该值。", requiredMode = Schema.RequiredMode.REQUIRED, example = "DC_MANUAL")
    private String code;

    @Schema(description = "来源名称，仅用于界面展示。", requiredMode = Schema.RequiredMode.REQUIRED, example = "数采人工打标")
    private String name;

}

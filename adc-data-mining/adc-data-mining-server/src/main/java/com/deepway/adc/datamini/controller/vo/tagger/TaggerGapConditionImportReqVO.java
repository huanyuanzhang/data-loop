package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

/**
 * Tagger 缺口条件导入请求：按 dm_clip 条件批量圈选已标准化 clip 并对账导入缺口，
 * 导入完成后固定按本次新插入缺口立即扇出补扫作业（每命中 tagger 一个 BACKFILL 作业）。
 */
@Data
@Schema(description = "Tagger 缺口条件导入请求")
public class TaggerGapConditionImportReqVO {

    @Schema(description = "筛选条件（状态服务端固定 STANDARDIZED，不接受传值）",
            requiredMode = Schema.RequiredMode.REQUIRED)
    @Valid
    @NotNull(message = "筛选条件不能为空")
    private TaggerGapImportFilterReqVO filter;

    @Schema(description = "扇出作业参数（可空取系统默认）")
    @Valid
    private TaggerGapImportDispatchParamsVO dispatchParams;
}

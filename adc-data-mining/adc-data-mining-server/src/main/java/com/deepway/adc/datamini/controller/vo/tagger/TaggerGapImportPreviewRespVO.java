package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

/**
 * Tagger 缺口条件导入预览计数（无副作用）：前端先预览再导入，超限时禁导并提示收窄条件。
 */
@Data
@Schema(description = "Tagger 缺口条件导入预览计数")
public class TaggerGapImportPreviewRespVO {

    @Schema(description = "条件命中的已标准化 clip 数")
    private long matchedClipCount;

    @Schema(description = "单次导入 clip 数上限")
    private int maxClips;

    @Schema(description = "是否超过上限（true 时禁止导入，请收窄筛选条件）")
    private boolean exceeded;
}

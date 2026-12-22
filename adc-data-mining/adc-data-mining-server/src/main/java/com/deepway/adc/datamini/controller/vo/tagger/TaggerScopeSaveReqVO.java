package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * Tagger 适用范围保存请求（G2；upsert 语义）
 * <p>
 * 时间窗判定语义：effective_from ≤ clip 创建时间 ≤ effective_to（NULL 端不限）。
 */
@Data
@Schema(description = "Tagger 适用范围保存请求")
public class TaggerScopeSaveReqVO {

    @Schema(description = "规则 ID（更新时传；新增不传）", example = "1")
    private Long id;

    @Schema(description = "归属 tagger ID（新增必传）", example = "1")
    private Long taggerId;

    @Schema(description = "适用来源类型（新增必传；传 ALL 表示适用全部来源类型，未来新增来源自动覆盖；否则为 SourceTypeEnum 枚举值）", example = "ALL")
    private String sourceType;

    @Schema(description = "是否启用（NULL 视为 false）", example = "true")
    private Boolean enabled;

    @Schema(description = "生效时间窗起（NULL = 不限）")
    private LocalDateTime effectiveFrom;

    @Schema(description = "生效时间窗止（NULL = 不限）")
    private LocalDateTime effectiveTo;
}

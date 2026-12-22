package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * Tagger 适用范围响应（替代 TaggerScopeDO 对外透出）
 */
@Data
@Schema(description = "Tagger 适用范围响应")
public class TaggerScopeRespVO {

    @Schema(description = "规则自增主键", example = "1")
    private Long id;

    @Schema(description = "归属 tagger ID", example = "1")
    private Long taggerId;

    @Schema(description = "适用来源类型（ALL = 全部来源类型）", example = "ALL")
    private String sourceType;

    @Schema(description = "是否启用", example = "true")
    private Boolean enabled;

    @Schema(description = "生效时间窗起（NULL = 不限）")
    private LocalDateTime effectiveFrom;

    @Schema(description = "生效时间窗止（NULL = 不限）")
    private LocalDateTime effectiveTo;

    @Schema(description = "创建时间")
    private LocalDateTime createdAt;

    @Schema(description = "更新时间")
    private LocalDateTime updatedAt;
}

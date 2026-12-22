package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;

/**
 * Tagger 版本响应（替代 TaggerVersionDO 对外透出）
 */
@Data
@Schema(description = "Tagger 版本响应")
public class TaggerVersionRespVO {

    @Schema(description = "版本行自增主键", example = "1")
    private Long id;

    @Schema(description = "归属 tagger ID", example = "1")
    private Long taggerId;

    @Schema(description = "版本号", example = "v1.4")
    private String version;

    @Schema(description = "状态：ACTIVE / DEPRECATED", example = "ACTIVE")
    private String status;

    @Schema(description = "变更说明")
    private String releaseNote;

    @Schema(description = "激活时间")
    private LocalDateTime activatedAt;

    @Schema(description = "激活人")
    private String activatedBy;

    @Schema(description = "创建时间")
    private LocalDateTime createdAt;

    @Schema(description = "更新时间")
    private LocalDateTime updatedAt;
}

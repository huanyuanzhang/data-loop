package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

/**
 * Tagger 版本登记请求（G2；平台侧先发版、本系统后登记）
 */
@Data
@Schema(description = "Tagger 版本登记请求")
public class TaggerVersionRegisterReqVO {

    @Schema(description = "归属 tagger ID", example = "1")
    private Long taggerId;

    @Schema(description = "版本号（如 v1.4）", example = "v1.4")
    private String version;

    @Schema(description = "变更说明（人工填，用于追溯）")
    private String releaseNote;
}

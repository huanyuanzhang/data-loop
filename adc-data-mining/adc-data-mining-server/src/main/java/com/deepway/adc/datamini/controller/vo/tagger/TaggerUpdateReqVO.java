package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

/**
 * Tagger 基础信息更新请求（G1/G2）
 */
@Data
@Schema(description = "Tagger 基础信息更新请求")
public class TaggerUpdateReqVO {

    @Schema(description = "Tagger ID", example = "1")
    private Long id;

    @Schema(description = "显示名", example = "天气标签器")
    private String taggerName;

    @Schema(description = "责任人", example = "zhangsan")
    private String owner;

    @Schema(description = "说明")
    private String description;
}

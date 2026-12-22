package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

/**
 * Tagger 注册请求（G1）
 */
@Data
@Schema(description = "Tagger 注册请求")
public class TaggerCreateReqVO {

    @Schema(description = "业务唯一码（如 weather）", example = "weather")
    private String taggerCode;

    @Schema(description = "显示名", example = "天气标签器")
    private String taggerName;

    @Schema(description = "责任人", example = "zhangsan")
    private String owner;

    @Schema(description = "说明")
    private String description;
}

package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

/**
 * Tagger 标签清单批量保存响应：前端据此提示「新增 N 条，跳过 M 条」
 */
@Data
@Schema(description = "Tagger 标签清单批量保存响应")
public class TaggerTagSaveRespVO {

    @Schema(description = "新增（含复活历史逻辑删除行）的行数", example = "3")
    private Integer added;

    @Schema(description = "已存在活跃关联而被跳过的行数", example = "1")
    private Integer skipped;
}

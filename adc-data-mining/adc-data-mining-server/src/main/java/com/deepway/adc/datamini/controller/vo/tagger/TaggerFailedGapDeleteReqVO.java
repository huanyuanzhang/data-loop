package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.util.List;

/**
 * FAILED 缺口删除请求（仅滞留行：无主或挂终态任务且无在途；status 行不动，fail_count 延续连续失败语义）
 */
@Data
@Schema(description = "FAILED 缺口删除请求")
public class TaggerFailedGapDeleteReqVO {

    @NotEmpty(message = "ids 不能为空")
    @Size(max = 100, message = "单次最多删除 100 行")
    @Schema(description = "gap 主键列表（≤100）", example = "[1, 2]")
    private List<Long> ids;
}

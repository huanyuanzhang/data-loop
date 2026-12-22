package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;
import lombok.Data;

import java.util.List;

/**
 * FAILED 缺口人工重试请求（清零 fail_count + 立即认领进 MANUAL RETRY 任务直接发起）
 */
@Data
@Schema(description = "FAILED 缺口人工重试请求")
public class TaggerFailedGapRetryReqVO {

    @NotEmpty(message = "ids 不能为空")
    @Size(max = 100, message = "单次最多重试 100 行")
    @Schema(description = "gap 主键列表（≤100）", example = "[1, 2]")
    private List<Long> ids;
}

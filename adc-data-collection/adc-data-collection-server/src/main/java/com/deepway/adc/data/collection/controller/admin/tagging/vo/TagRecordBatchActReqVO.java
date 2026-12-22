package com.deepway.adc.data.collection.controller.admin.tagging.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

import java.util.List;

/**
 * 打标记录批量操作 Request VO。
 *
 * <p>action 取值 confirm / withdraw / invalidate，见 TagRecordActEnum；
 * 每种操作允许的源状态与目标状态由枚举封装，Service 统一校验。</p>
 */
@Schema(description = "管理后台 - 打标记录批量操作 Request VO")
@Data
public class TagRecordBatchActReqVO {

    @Schema(description = "记录ID集合", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotEmpty(message = "记录ID不能为空")
    private List<Long> ids;

    @Schema(description = "操作类型：confirm / withdraw / invalidate", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotNull(message = "操作类型不能为空")
    private String action;
}

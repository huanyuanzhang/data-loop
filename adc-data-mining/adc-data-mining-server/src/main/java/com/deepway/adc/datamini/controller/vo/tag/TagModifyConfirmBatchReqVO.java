package com.deepway.adc.datamini.controller.vo.tag;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotEmpty;
import lombok.Data;

import java.util.List;

/**
 * 标签修改批量确认请求 VO（全部确认）。
 *
 * <p>逐条独立事务确认：一条失败不阻塞其余，响应返回成功/失败明细。
 * 前端须先拉取该 clip 全部待确认 id（非仅当前页）。</p>
 */
@Schema(description = "管理后台 - 标签修改批量确认 Request VO")
@Data
public class TagModifyConfirmBatchReqVO {

    @Schema(description = "待确认记录ID列表", requiredMode = Schema.RequiredMode.REQUIRED)
    @NotEmpty(message = "确认记录ID不能为空")
    private List<Long> ids;
}

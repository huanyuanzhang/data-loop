package com.deepway.adc.datamini.controller.vo.tag;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;

/**
 * 标签修改批量确认响应 VO。
 *
 * <p>逐条独立事务：成功项返回置态后的记录，失败项携带原因明细，
 * 前端据此弹出批量结果提示框。</p>
 */
@Schema(description = "管理后台 - 标签修改批量确认 Response VO")
@Data
public class TagModifyConfirmBatchRespVO {

    @Schema(description = "确认成功的记录列表（已生效）")
    private List<TagModifyRecordRespVO> successList;

    @Schema(description = "确认失败的明细列表（含原因）")
    private List<TagModifyConfirmFailureVO> failureList;
}

package com.deepway.adc.data.collection.controller.admin.tagging.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

/**
 * CLIP 手动重匹配汇总 Response VO。
 */
@Schema(description = "管理后台 - CLIP 手动重匹配汇总 Response VO")
@Data
public class TagClipRematchRespVO {

    @Schema(description = "成功重匹配数量")
    private Integer successCount = 0;

    @Schema(description = "因正在匹配而冲突跳过的数量")
    private Integer conflictCount = 0;

    @Schema(description = "台账不存在或匹配失败的数量")
    private Integer failedCount = 0;

    public void incrementSuccessCount() {
        successCount++;
    }

    public void incrementConflictCount() {
        conflictCount++;
    }

    public void incrementFailedCount() {
        failedCount++;
    }
}

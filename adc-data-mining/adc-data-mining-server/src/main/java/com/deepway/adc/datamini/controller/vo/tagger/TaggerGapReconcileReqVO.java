package com.deepway.adc.datamini.controller.vo.tagger;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;

/**
 * gap 增量对账导入请求（D-02 / D-03）：数仓 T+1 完整发布的候选 clip 清单。
 * <p>
 * 应用侧按当前配置逐项复核后增量补入无主待处理缺口；候选清单不是删除指令，无主多余行清理需显式开启。
 */
@Data
@Schema(description = "gap 增量对账导入请求")
public class TaggerGapReconcileReqVO {

    @Schema(description = "唯一快照标识（数仓产出，留痕 / 日志）")
    private String snapshotId;

    @Schema(description = "候选 clip 编号列表（应用侧按当前 Requirement 复核后补入）",
            requiredMode = Schema.RequiredMode.REQUIRED)
    private List<String> clipNos;

    @Schema(description = "是否清理无主多余行（默认 false）：仅删除复核后确认不再需要且无主（task_id IS NULL）的行")
    private Boolean cleanupObsolete;
}

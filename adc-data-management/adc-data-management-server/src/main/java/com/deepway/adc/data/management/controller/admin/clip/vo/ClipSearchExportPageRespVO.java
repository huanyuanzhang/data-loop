package com.deepway.adc.data.management.controller.admin.clip.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.List;

/**
 * 数据挖掘页面查询条件导出 Clip 清单（游标分批）Response VO
 */
@Schema(description = "数据挖掘页面查询条件导出 Clip 清单（游标分批）Response VO")
@Data
public class ClipSearchExportPageRespVO {

    @Schema(description = "本批导出行")
    private List<ClipSearchExportRespVO> clips;

    @Schema(description = "本批扫描到的最后一个 clip id（原样透传给下一批 cursor.lastClipId）", example = "128456")
    private Long lastClipId;

    @Schema(description = "是否还有下一批（本批扫描数达到 limit 即为 true）")
    private Boolean hasMore;

    @Schema(description = "可导出总数（仅首批返回，已剔除 raw_segment 为 db3 的 Clip，与导出行口径一致）", example = "120000")
    private Long total;
}

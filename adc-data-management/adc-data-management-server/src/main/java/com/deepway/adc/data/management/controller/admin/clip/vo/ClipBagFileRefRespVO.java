package com.deepway.adc.data.management.controller.admin.clip.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

@Schema(description = "管理后台 - Clip-BagFile 关联 Response VO")
@Data
public class ClipBagFileRefRespVO {

    @Schema(description = "主键")
    private Long id;

    @Schema(description = "BagFile ID")
    private Long bagFileId;

    @Schema(description = "分片序号（0-based）")
    private Integer seqIndex;

    @Schema(description = "Bag 文件路径（BOS URI）")
    private String fileUri;

    @Schema(description = "在该文件中的起始时间戳（ns）")
    private Long startNs;

    @Schema(description = "在该文件中的结束时间戳（ns）")
    private Long endNs;

}

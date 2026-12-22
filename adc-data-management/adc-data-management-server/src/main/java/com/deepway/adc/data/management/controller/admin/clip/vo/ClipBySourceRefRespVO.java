package com.deepway.adc.data.management.controller.admin.clip.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.util.Map;

@Schema(description = "管理后台 - Clip 批量查询（按业务来源 ID）Response VO")
@Data
public class ClipBySourceRefRespVO {

    @Schema(description = "Clip 业务编号", requiredMode = Schema.RequiredMode.REQUIRED)
    private String clipNo;

    @Schema(description = "clip 路径")
    private String clipPath;

    @Schema(description = "业务来源：COLLECTION/TRIGGER/PINGCODE/MANUAL/MINING")
    private String sourceType;

    @Schema(description = "业务来源 ID（PingCode ID）")
    private String sourceRefId;

    @Schema(description = "数据来源类型：RAW_DATA/SLICE_DATA")
    private String cutSourceType;

    @Schema(description = "数据来源 ID")
    private String cutSourceId;

    @Schema(description = "车辆 ID")
    private String vehicleId;

    @Schema(description = "时长（秒）")
    private Integer durationSec;

    @Schema(description = "质检状态：UNKNOWN/PASS/WARNING/FAIL")
    private String qualityStatus;

    @Schema(description = "处理状态：SEGMENTED/STANDARDIZING/STANDARDIZED/FAILED")
    private String processStatus;

    @Schema(description = "标注状态明细透传：{taskType: 明细 JSON 原样返回}，明细含 status（1=标注中 2=已验收）、gtPath、deliveryDate 等")
    private Map<String, Object> labelStatus;

}

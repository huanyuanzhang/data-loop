package com.deepway.adc.data.management.controller.admin.clip.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;

import java.time.LocalDateTime;
import java.util.Map;

@Schema(description = "管理后台 - Clip Response VO")
@Data
public class ClipRespVO {

    @Schema(description = "主键", requiredMode = Schema.RequiredMode.REQUIRED, example = "1")
    private Long id;

    @Schema(description = "Clip 业务编号", requiredMode = Schema.RequiredMode.REQUIRED)
    private String clipNo;

    @Schema(description = "车辆 ID")
    private String vehicleId;

    @Schema(description = "clip路径")
    private String clipPath;

    @Schema(description = "业务来源：COLLECTION/TRIGGER/PINGCODE/MANUAL/MINING")
    private String sourceType;

    @Schema(description = "业务来源 ID")
    private String sourceRefId;

    @Schema(description = "PingCode 跳转链接（业务来源为 PINGCODE 时返回）")
    private String pingCodeUrl;

    @Schema(description = "PingCode 工作项 ID（业务来源为 PINGCODE 时返回）")
    private String pingCodeId;

    @Schema(description = "数据来源类型：RAW_DATA/SLICE_DATA")
    private String cutSourceType;

    @Schema(description = "数据来源 ID")
    private String cutSourceId;

    @Schema(description = "时长（秒）")
    private Integer durationSec;

    @Schema(description = "处理状态")
    private String processStatus;

    @Schema(description = "质量状态")
    private String qualityStatus;

    @Schema(description = "生命周期状态")
    private String lifecycleStatus;

    @Schema(description = "标注状态明细透传：{taskType: 明细 JSON 原样返回}，明细含 status（1=标注中 2=已验收）、gtPath、deliveryDate 等")
    private Map<String, Object> labelStatus;

    @Schema(description = "开始时间")
    private LocalDateTime startTime;

    @Schema(description = "结束时间")
    private LocalDateTime endTime;

    @Schema(description = "可用产物数量")
    private Long artifactCount;

    @Schema(description = "创建时间")
    private LocalDateTime createTime;

}

package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.Valid;
import lombok.Data;

import java.util.List;

@Data
@Schema(description = "管理后台 - Trigger 配置版本灰度发布 Request VO")
public class TriggerReleaseReqVO {

    @Schema(description = "配置 ID", example = "cfg_prod")
    private String configId;

    @Schema(description = "配置版本号", example = "6")
    private Integer version;

    @Schema(description = "发布批次，未传后端自动生成", example = "batch-cfg-prod-v6-20260730150000")
    private String releaseBatch;

    @NotEmpty
    @Schema(description = "灰度发布车辆 ID 列表")
    private List<String> vehicleIds;

    @Schema(description = "灰度标识", example = "gray-10-percent")
    private String grayTag;

    @Schema(description = "生效时间，毫秒时间戳，仅作用于灰度阶段", example = "1785381562000")
    private Long effectiveTime;

    @Valid
    @Schema(description = "失败暂停阈值，仅作用于灰度阶段", implementation = TriggerFailurePauseThresholdVO.class)
    private TriggerFailurePauseThresholdVO failurePauseThreshold;

    @Valid
    @Schema(description = "单车重试策略，仅作用于灰度阶段", implementation = TriggerRetryStrategyVO.class)
    private TriggerRetryStrategyVO retryStrategy;

}

package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotEmpty;
import lombok.Data;

import java.util.List;

@Data
@Schema(description = "管理后台 - Trigger 配置版本正式发布 Request VO")
public class TriggerFormalReleaseReqVO {

    @NotEmpty
    @Schema(description = "灰度成功的发布批次，正式发布在同一批次上进行", example = "batch-cfg-prod-v6-20260730150000")
    private String releaseBatch;

    @Schema(description = "下发范围：VEHICLE_IDS（默认，指定车辆）或 VEHICLE_TYPE（按车型全量下发）", example = "VEHICLE_TYPE")
    private String deliveryScope;

    @Schema(description = "正式发布车辆 ID 列表。VEHICLE_IDS 模式下必填；VEHICLE_TYPE 模式下可省略", example = "[\"LSVAU2180N2123456\"]")
    private List<String> vehicleIds;

    @Schema(description = "黑名单车辆 ID 列表，仅 VEHICLE_TYPE 模式生效，列表中的车辆不纳入下发")
    private List<String> excludedVehicleIds;

    @Schema(description = "生效时间，毫秒时间戳，未传时复制灰度阶段的生效时间", example = "1785381562000")
    private Long effectiveTime;

    @Valid
    @Schema(description = "正式阶段的失败暂停阈值，未传时复制灰度阶段配置，不会覆盖灰度阶段记录", implementation = TriggerFailurePauseThresholdVO.class)
    private TriggerFailurePauseThresholdVO failurePauseThreshold;

    @Valid
    @Schema(description = "正式阶段的单车重试策略，未传时复制灰度阶段配置，不会覆盖灰度阶段记录", implementation = TriggerRetryStrategyVO.class)
    private TriggerRetryStrategyVO retryStrategy;

}

package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import com.deepway.adc.data.collection.enums.trigger.TriggerConfigStatus;
import com.deepway.adc.data.collection.enums.trigger.TriggerSoftwareVersionCompareOperator;
import com.deepway.adc.data.collection.enums.trigger.TriggerSoftwareVersion;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import lombok.Data;

@Data
public class TriggerConfigReqVO {

    @NotBlank
    @Schema(description = "配置名称")
    private String configName;

    @NotBlank
    @Schema(description = "车型标识")
    private String vehicleType;

    @Schema(description = "适用软件版本：RD+STABLE 通用、仅 RD、仅 STABLE")
    private TriggerSoftwareVersion softwareVersion;

    @Schema(description = "软件版本比较目标，格式如 V2.9.1.2-26W36")
    private String minSoftwareVersion;

    @Schema(description = "软件版本比较符：>、>=、<、<=、=；不传默认 >")
    private TriggerSoftwareVersionCompareOperator softwareVersionCompareOperator;

    @Schema(description = "配置描述")
    private String description;

    @Schema(description = "配置状态")
    private TriggerConfigStatus status;
}

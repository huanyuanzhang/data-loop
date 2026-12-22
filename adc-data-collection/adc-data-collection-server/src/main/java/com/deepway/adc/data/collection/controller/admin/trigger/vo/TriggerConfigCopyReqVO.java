package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import com.deepway.adc.data.collection.enums.trigger.TriggerSoftwareVersion;
import com.deepway.adc.data.collection.enums.trigger.TriggerSoftwareVersionCompareOperator;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import lombok.Data;

/**
 * 管理后台 - Trigger 配置复制 Request VO
 */
@Data
@Schema(description = "管理后台 - Trigger 配置复制 Request VO")
public class TriggerConfigCopyReqVO {

    @NotBlank
    @Schema(description = "源配置 ID", example = "cfg_E2501_RD+STABLE_prod")
    private String sourceConfigId;

    @NotBlank
    @Schema(description = "新配置名称")
    private String configName;

    @NotBlank
    @Schema(description = "新配置车型标识")
    private String vehicleType;

    @NotNull
    @Schema(description = "新配置适用软件版本类型")
    private TriggerSoftwareVersion softwareVersion;

    @Schema(description = "新配置软件版本比较目标，格式如 V2.9.1.2-26W36")
    private String minSoftwareVersion;

    @Schema(description = "软件版本比较符：>、>=、<、<=、=；不传默认 >")
    private TriggerSoftwareVersionCompareOperator softwareVersionCompareOperator;

    @Schema(description = "新配置描述")
    private String description;

}

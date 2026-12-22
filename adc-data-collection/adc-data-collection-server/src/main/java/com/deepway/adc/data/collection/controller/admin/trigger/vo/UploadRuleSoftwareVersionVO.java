package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import com.deepway.adc.data.collection.enums.trigger.TriggerSoftwareVersion;
import com.deepway.adc.data.collection.enums.trigger.TriggerSoftwareVersionCompareOperator;
import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.validation.constraints.NotNull;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Data;
import lombok.NoArgsConstructor;

/**
 * 上传规则引擎适用的软件版本范围。
 * <p>
 * 版本类型与 Trigger 配置域共用 {@link TriggerSoftwareVersion}，JSON 取值为其 code（大写）。
 */
@Data
@Builder
@NoArgsConstructor
@AllArgsConstructor
@Schema(description = "管理后台 - 上传规则引擎适用软件版本范围")
public class UploadRuleSoftwareVersionVO {

    @NotNull
    @Schema(description = "起始版本比较符：>、>=、<、<=、=")
    private TriggerSoftwareVersionCompareOperator operator;

    @Schema(description = "起始版本，如 2.0.0；留空表示对全部版本生效")
    private String version;

    @Schema(description = "结束版本（不含），如 3.0.0；留空表示不限上界")
    private String maxVersion;

    @NotNull
    @Schema(description = "适用软件版本类型：RD_STABLE（RD+STABLE 通用）/ RD（仅 RD）/ STABLE（仅 STABLE）")
    private TriggerSoftwareVersion softwareVersionType;
}

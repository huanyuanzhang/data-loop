package com.deepway.adc.data.collection.controller.admin.trigger.vo;

import com.deepway.adc.framework.common.pojo.PageParam;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.ToString;
import org.springframework.util.StringUtils;

@Schema(description = "管理后台 - 上传规则引擎分页 Request VO")
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class UploadRuleEnginePageReqVO extends PageParam {

    @Schema(description = "引擎名称，模糊匹配")
    private String name;

    @Schema(description = "适用车型，精确匹配（车型数组包含该值）")
    private String vehicleType;

    public void setName(String name) {
        this.name = StringUtils.hasText(name) ? name.trim() : null;
    }

    public void setVehicleType(String vehicleType) {
        this.vehicleType = StringUtils.hasText(vehicleType) ? vehicleType.trim() : null;
    }
}

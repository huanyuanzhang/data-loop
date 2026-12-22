package com.deepway.adc.system.controller.open.vo.app;

import com.deepway.adc.framework.common.pojo.PageParam;
import io.swagger.v3.oas.annotations.media.Schema;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.ToString;

@Schema(description = "管理后台 - 开放平台应用分页 Request VO")
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class AppPageReqVO extends PageParam {

    @Schema(description = "应用名称，模糊匹配")
    private String appName;

    @Schema(description = "业务唯一标识，精确匹配")
    private String appCode;

    @Schema(description = "启用状态：1=启用，2=禁用")
    private Integer enabledStatus;

}
